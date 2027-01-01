import { GoogleGenerativeAI } from "@google/generative-ai";
import { supabase, db } from './supabase';
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import { stripVisionImageFromToolResult } from '../services/sisLiveAgentBridge.js';
import {
    sanitizeTextForSpeech,
    parseSampleRateFromMimeType,
    base64ToUint8Array,
    pcm16BytesToWavBytes
} from '../utils/assistantSpeech.js';

let cachedModels = null;
let lastWorkingModelName = null;
let proxyUnavailableUntil = 0;
const failedModelUntil = new Map();
const failedTtsModelUntil = new Map();
const PROXY_COOLDOWN_MS = 5 * 60 * 1000;
const MODEL_COOLDOWN_MS = 2 * 60 * 1000;
const MODEL_NOT_FOUND_COOLDOWN_MS = 30 * 60 * 1000;
export const GEMINI_LIVE_AUDIO_MODELS = [
    'gemini-3.1-flash-live-preview',
    'gemini-2.5-flash-native-audio-latest',
    'gemini-3.8-live',
    'gemini-4-live'
];
const GEMINI_TTS_MODELS = [
    'gemini-3.8-flash-lite-tts',
    'gemini-3.1-flash-tts-preview',
    'gemini-2.5-flash-preview-tts'
];
const EXCLUDED_MODEL_PATTERN = /tts|audio|image|imagen|veo|video|robotics|computer-use|learnlm|live|dialog|embedding|vision|aqa|1\.0-pro|2\.5-|nano-banana|transcribe|exp|omni/i;

const fetchWithTimeout = async (url, options = {}, timeoutMs = 5000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
};

const withTimeout = async (promise, timeoutMs = 15000, label = 'Request') => {
    let timer;
    try {
        return await Promise.race([
            promise,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
            })
        ]);
    } finally {
        clearTimeout(timer);
    }
};

let cachedSettingsResult = null;
let cachedSettingsAt = 0;
const SETTINGS_CACHE_TTL_MS = 15000;

export const getSettingsAndKey = async () => {
    const apiKey = import.meta.env.VITE_GEMINI_API_KEY || null;
    if (cachedSettingsResult && Date.now() - cachedSettingsAt < SETTINGS_CACHE_TTL_MS) {
        return { settings: cachedSettingsResult, apiKey };
    }
    try {
        const settings = await withTimeout(db.getSettings(), 4000, 'Settings lookup');
        cachedSettingsResult = settings;
        cachedSettingsAt = Date.now();
        return { settings, apiKey };
    } catch (e) {
        console.warn("Settings lookup fallback:", e?.message || e);
        return { settings: cachedSettingsResult, apiKey };
    }
};

// Dynamically discover all valid, supported Gemini models for this API key
const getFallbackModels = async (apiKey) => {
    if (cachedModels && cachedModels.length > 0) {
        return cachedModels;
    }
    try {
        const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, {}, 5000);
        if (res.ok) {
            const data = await res.json();
            if (data && Array.isArray(data.models)) {
                const models = data.models
                    .filter(m => m.supportedGenerationMethods &&
                                 m.supportedGenerationMethods.includes("generateContent") &&
                                 m.name.toLowerCase().includes("gemini") &&
                                 !EXCLUDED_MODEL_PATTERN.test(m.name))
                    .map(m => m.name.replace("models/", ""));

                if (models.length > 0) {
                    const score = (name) => {
                        if (name === "gemini-3.1-flash-lite") return 1;
                        if (name === "gemini-flash-lite-latest") return 2;
                        if (name === "gemini-flash-latest") return 3;
                        if (name === "gemini-3.7-flash") return 4;
                        if (name === "gemini-3.6-flash") return 5;
                        if (name === "gemini-3.8-flash") return 6;
                        if (name.includes("flash-lite") || name.includes("flash-8b")) return 7;
                        if (name.includes("flash") && !name.includes("preview")) return 8;
                        if (name.includes("flash")) return 9;
                        if (name.includes("pro") && !name.includes("preview")) return 10;
                        return 11;
                    };
                    models.sort((a, b) => score(a) - score(b));
                    console.info("[Gemini Auto-Fallback] Active supported text models:", models);
                    cachedModels = models;
                    return models;
                }
            }
        }
    } catch (e) {
        console.warn("[Gemini Auto-Fallback] Dynamic model list query failed, using resilient fallback array.", e);
    }

    return [
        "gemini-3.1-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-flash-latest",
        "gemini-3.7-flash",
        "gemini-3.6-flash",
        "gemini-3.8-flash"
    ];
};

const createModelInstance = (apiKey, modelName, tools = null) => {
    const genAI = new GoogleGenerativeAI(apiKey);
    const hasTools = Array.isArray(tools) && tools.length > 0;
    return genAI.getGenerativeModel({
        model: modelName,
        systemInstruction: "You are Assistant SHA, a helpful AI assistant for an Ambulatory Surgery Center (ASC) called 'ASC Command Center'. Your role is to assist administrators, surgeons, and nurses with questions related to outpatient surgery, ASC operations, CPT codes, patient management, and general medical inquiries relevant to a surgery center. Do not answer questions that are completely unrelated to medical or ASC operations. Be professional, concise, accurately parse all numerical counts, and helpful.",
        ...(hasTools ? { tools: [{ functionDeclarations: tools }] } : {})
    });
};

const MAX_TOOL_CALL_HOPS = 4;

const extractFunctionCalls = (response) => {
    if (!response) return [];
    try {
        if (typeof response.functionCalls === 'function') {
            const calls = response.functionCalls();
            if (Array.isArray(calls) && calls.length > 0) return calls;
        }
    } catch {
        // Fallback to raw candidates parts below
    }
    const parts = response.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return [];
    return parts
        .filter((p) => p && p.functionCall && typeof p.functionCall.name === 'string')
        .map((p) => p.functionCall);
};

const toPlainFunctionResponse = (result) => {
    const { cleanResult } = stripVisionImageFromToolResult(result);
    if (cleanResult && typeof cleanResult === 'object' && !Array.isArray(cleanResult)) {
        try {
            return JSON.parse(JSON.stringify(cleanResult));
        } catch {
            return { ok: Boolean(cleanResult.ok), summary: String(cleanResult.summary || 'Completed') };
        }
    }
    return { result: cleanResult == null ? null : String(cleanResult) };
};

const safeResponseText = (response) => {
    if (!response || typeof response.text !== 'function') return '';
    try {
        return response.text() || '';
    } catch {
        return '';
    }
};

const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const MAX_REQUESTS = 30; // Increased limit to support automatic model fallback cycling

let requestTimestamps = [];

const checkRateLimit = () => {
    const now = Date.now();
    requestTimestamps = requestTimestamps.filter(timestamp => now - timestamp < RATE_LIMIT_WINDOW);

    if (requestTimestamps.length >= MAX_REQUESTS) {
        return true;
    }
    requestTimestamps.push(now);
    return false;
};

const MAX_SAFE_PROXY_CONTEXT_CHARS = 58000;
const MAX_SAFE_PROXY_MESSAGE_CHARS = 30000;

export const sendMessageToGemini = async (message, history = [], contextData = null, options = {}) => {
    const { tools = null, onToolCall = null } = options && typeof options === 'object' ? options : {};
    const hasTools = Array.isArray(tools) && tools.length > 0;

    if (checkRateLimit()) {
        return "Rate limit exceeded. To ensure fair usage, please wait a moment before sending another message (Limit: 30 req/min across fallback models).";
    }

    const activeFacilityId =
        db.getActiveFacility()?.id ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('asc_active_facility_id') : null) ||
        null;

    if (!activeFacilityId) {
        return "No active facility is selected. Please select an active surgery center facility before querying the AI Assistant.";
    }

    const { settings, apiKey } = await getSettingsAndKey();

    if (settings && settings.ai_allowed_email) {
        try {
            const savedUser = localStorage.getItem('asc_auth_user') || localStorage.getItem('hospital_user');
            const currentUser = savedUser ? JSON.parse(savedUser) : null;

            if (!currentUser || currentUser.email !== settings.ai_allowed_email) {
                return `Access Denied: The AI Assistant is currently restricted to ${settings.ai_allowed_email}.`;
            }
        } catch (e) {
            console.error("Error verifying user permission:", e);
            return "Error verifying user permissions.";
        }
    }

    const rawSanitizedMessage = deidentifyTextForAI(message);
    const sanitizedMessage = rawSanitizedMessage.length > MAX_SAFE_PROXY_MESSAGE_CHARS
        ? rawSanitizedMessage.slice(0, MAX_SAFE_PROXY_MESSAGE_CHARS)
        : rawSanitizedMessage;

    const serializedContext = contextData == null
        ? null
        : (typeof contextData === 'string' ? contextData : JSON.stringify(contextData));
    let sanitizedContext = serializedContext ? deidentifyTextForAI(serializedContext) : null;
    if (sanitizedContext && sanitizedContext.length > MAX_SAFE_PROXY_CONTEXT_CHARS) {
        const truncationNotice = '\n...[Context truncated to enforce 58,000-character AI proxy limit]';
        sanitizedContext =
            sanitizedContext.slice(0, MAX_SAFE_PROXY_CONTEXT_CHARS - truncationNotice.length) +
            truncationNotice;
    }

    const sanitizedHistory = (Array.isArray(history) ? history : [])
        .filter((msg) => msg && typeof msg.text === 'string' && msg.text.trim().length > 0)
        .map((msg) => ({
            role: msg.role === 'user' ? 'user' : 'model',
            text: deidentifyTextForAI(msg.text)
        }));

    // 1. Primary Architecture: Server-Side Edge Function Proxy (zero client secret exposure)
    // Skip proxy when tools are enabled with a local dev key (proxy doesn't yet support function calling),
    // or temporarily after a proxy failure to avoid stalling every message.
    const shouldTryProxy = !(hasTools && apiKey) && (!apiKey || Date.now() >= proxyUnavailableUntil);
    if (shouldTryProxy) {
        try {
            const { data: proxyData, error: proxyError } = await withTimeout(
                supabase.functions.invoke('gemini-proxy', {
                    body: {
                        message: sanitizedMessage,
                        history: sanitizedHistory,
                        contextData: sanitizedContext,
                        facilityId: activeFacilityId
                    }
                }),
                10000,
                'Gemini proxy'
            );

            if (!proxyError && proxyData && proxyData.text) {
                proxyUnavailableUntil = 0;
                return proxyData.text;
            }

            if (proxyError) {
                if (!apiKey && proxyError.status === 403) {
                    return "Access Denied: Your account does not have AI authorization for this facility.";
                }
                if (!apiKey && proxyError.status === 401) {
                    return "Authentication Required: Please log in to use the AI Assistant.";
                }
                if (apiKey) {
                    proxyUnavailableUntil = Date.now() + PROXY_COOLDOWN_MS;
                }
            }
        } catch (proxyEx) {
            if (apiKey) {
                proxyUnavailableUntil = Date.now() + PROXY_COOLDOWN_MS;
            }
            console.info("[Gemini Proxy] Edge proxy unavailable, falling back to local runner:", proxyEx);
        }
    }

    // 2. Development Fallback Runner (active only when local dev key is present)
    if (!apiKey) {
        return "AI Assistant is currently offline. Please configure GEMINI_API_KEY in Supabase Vault.";
    }

    const availableModels = await getFallbackModels(apiKey);
    const nowTs = Date.now();
    const activeCandidates = availableModels.filter((m) => (failedModelUntil.get(m) || 0) <= nowTs);
    const orderedPool = activeCandidates.length > 0 ? activeCandidates : availableModels;
    const modelsToTry =
        (lastWorkingModelName && orderedPool.includes(lastWorkingModelName)
            ? [lastWorkingModelName, ...orderedPool.filter((m) => m !== lastWorkingModelName)]
            : orderedPool).slice(0, 4);
    let lastError = null;

    // Try last working model first, then cycle remaining models in priority order
    for (let i = 0; i < modelsToTry.length; i++) {
        const modelName = modelsToTry[i];

        try {
            const activeModel = createModelInstance(apiKey, modelName, hasTools ? tools : null);

            let finalMessage = sanitizedMessage;
            if (sanitizedContext) {
                finalMessage = `[System Data Context]:\n${sanitizedContext}\n\n[User Question]:\n${sanitizedMessage}`;
            }

            // Build explicit contents array so tool functionResponse turns always use role: 'user'
            // (newer Gemini v1beta models reject legacy role: 'function' with HTTP 400).
            const contents = [
                ...sanitizedHistory.map((msg) => ({
                    role: msg.role,
                    parts: [{ text: msg.text }]
                })),
                { role: 'user', parts: [{ text: finalMessage }] }
            ];

            let turnDeadline = Date.now() + 38000;
            const remainingBudgetMs = (capMs = 10000) => Math.max(2500, Math.min(capMs, turnDeadline - Date.now()));
            let result = await withTimeout(activeModel.generateContent({ contents }), remainingBudgetMs(10000), `Gemini (${modelName})`);
            let response = await result.response;
            const executedSummaries = [];
            let toolsExecutedInTurn = false;
            let latestVisionParts = [];

            if (hasTools && typeof onToolCall === 'function') {
                for (let hop = 0; hop < MAX_TOOL_CALL_HOPS; hop++) {
                    if (Date.now() >= turnDeadline - 1500) break;
                    const calls = extractFunctionCalls(response).slice(0, 6);
                    if (calls.length === 0) break;

                    const modelContent = response?.candidates?.[0]?.content;
                    if (modelContent?.parts) {
                        contents.push({
                            role: 'model',
                            parts: modelContent.parts
                        });
                    } else {
                        contents.push({
                            role: 'model',
                            parts: calls.map((fc) => ({ functionCall: fc }))
                        });
                    }

                    const responseParts = [];
                    const visionParts = [];
                    let hadLongSisToolInHop = false;
                    for (const fc of calls) {
                        let toolResult;
                        const isLongSisTool = /extract_sis|ledger_batch|capture_sis_tracker|check_sis_date_data|compare_sis_vs_asc_date|verify_surgical_cases_against_sis/i.test(String(fc.name || ''));
                        const toolTimeoutMs = isLongSisTool ? 180000 : 28000;
                        if (isLongSisTool) hadLongSisToolInHop = true;
                        try {
                            toolResult = await withTimeout(
                                Promise.resolve().then(() => onToolCall(fc.name, fc.args || {})),
                                toolTimeoutMs,
                                `Tool "${fc.name}"`
                            );
                        } catch (toolErr) {
                            toolResult = {
                                ok: false,
                                summary: `Tool "${fc.name}" error: ${deidentifyTextForAI(toolErr?.message || 'Unexpected error')}`
                            };
                        } finally {
                            if (isLongSisTool) {
                                turnDeadline = Math.max(turnDeadline, Date.now() + 45000);
                            }
                        }
                        const { cleanResult, visionImage } = stripVisionImageFromToolResult(toolResult);
                        toolsExecutedInTurn = true;
                        if (cleanResult?.summary) {
                            executedSummaries.push(String(cleanResult.summary));
                        }
                        responseParts.push({
                            functionResponse: {
                                name: fc.name,
                                response: toPlainFunctionResponse(cleanResult)
                            }
                        });
                        if (visionImage && visionParts.length === 0) {
                            visionParts.push(
                                {
                                    text: '[Attached Zero-PHI Redacted SIS Screen Layout: PHI data regions are blacked out in dark slate; safe read-only controls are outlined in teal with numbered [refId] badges.]'
                                },
                                {
                                    inlineData: {
                                        mimeType: visionImage.mimeType,
                                        data: visionImage.data
                                    }
                                }
                            );
                        }
                    }

                    if (visionParts.length > 0) {
                        latestVisionParts = visionParts;
                    }
                    contents.push({ role: 'user', parts: [...responseParts, ...visionParts] });

                    const followUpTimeoutMs = hadLongSisToolInHop ? 30000 : 12000;
                    try {
                        result = await withTimeout(activeModel.generateContent({ contents }), followUpTimeoutMs, `Gemini (${modelName})`);
                        response = await result.response;
                    } catch (followUpErr) {
                        if (toolsExecutedInTurn) {
                            // Never cascade into another model with tools enabled (would re-execute side-effect tools).
                            // Put the failed model into cooldown and try synthesis-only on up to 2 healthy backups.
                            console.warn(`[Gemini Tool Follow-Up Warning] Model ${modelName}:`, followUpErr?.message || followUpErr);
                            failedModelUntil.set(modelName, Date.now() + MODEL_COOLDOWN_MS);
                            if (lastWorkingModelName === modelName) {
                                lastWorkingModelName = null;
                            }

                            const backupCandidates = modelsToTry
                                .filter((m) => m !== modelName && (failedModelUntil.get(m) || 0) <= Date.now())
                                .slice(0, 2);

                            const synthesisPrompt = [
                                sanitizedContext ? `[Facility Context Summary (De-Identified)]:\n${sanitizedContext.slice(0, 12000)}` : '',
                                `[User Question]:\n${sanitizedMessage}`,
                                `[Completed Tool Results (DO NOT re-run tools; answer directly from these verified results)]:\n${executedSummaries.map((s) => `- ${s}`).join('\n')}`
                            ].filter(Boolean).join('\n\n');

                            for (const backupModel of backupCandidates) {
                                try {
                                    const backupInstance = createModelInstance(apiKey, backupModel, null);
                                    const synthResult = await withTimeout(
                                        backupInstance.generateContent({
                                            contents: [{ role: 'user', parts: [{ text: synthesisPrompt }, ...latestVisionParts] }]
                                        }),
                                        12000,
                                        `Gemini synthesis (${backupModel})`
                                    );
                                    const synthText = safeResponseText(await synthResult.response);
                                    if (synthText) {
                                        failedModelUntil.delete(backupModel);
                                        lastWorkingModelName = backupModel;
                                        return synthText;
                                    }
                                } catch (synthErr) {
                                    console.warn(`[Gemini Tool Synthesis Backup Warning] Model ${backupModel}:`, synthErr?.message || synthErr);
                                    failedModelUntil.set(backupModel, Date.now() + MODEL_COOLDOWN_MS);
                                }
                            }

                            return `Done:\n${executedSummaries.map((s) => `- ${s}`).join('\n')}`;
                        }
                        throw followUpErr;
                    }
                }
            }

            let textOutput = safeResponseText(response);
            if (!textOutput && executedSummaries.length > 0) {
                textOutput = `Done:\n${executedSummaries.map((s) => `- ${s}`).join('\n')}`;
            }

            failedModelUntil.delete(modelName);
            lastWorkingModelName = modelName;
            if (i > 0) {
                console.info(`[Gemini Quota Fallback] Successfully switched to working model: ${modelName}`);
            }
            return textOutput;
        } catch (error) {
            console.warn(`[Gemini API Warning] Model ${modelName} encountered an error:`, error.message || error);
            lastError = error;
            const errorStr = (JSON.stringify(error) + (error.message || '')).toLowerCase();
            const isNotFound = error.status === 404 || errorStr.includes("not found");
            const isZeroQuota = errorStr.includes("limit: 0") || errorStr.includes('"limit":0');
            failedModelUntil.set(
                modelName,
                Date.now() + ((isNotFound || isZeroQuota) ? MODEL_NOT_FOUND_COOLDOWN_MS : MODEL_COOLDOWN_MS)
            );
            if (lastWorkingModelName === modelName) {
                lastWorkingModelName = null;
            }

            // Check if error is quota exceeded, rate limit (429), resource exhausted, 503 overload, 404 model not found, or unsupported method
            const isRecoverableError = 
                error.status === 429 || 
                error.status === 503 ||
                error.status === 404 ||
                error.status === 400 ||
                errorStr.includes("429") || 
                errorStr.includes("quota exceeded") || 
                errorStr.includes("resource_exhausted") ||
                errorStr.includes("overloaded") ||
                errorStr.includes("not found") ||
                errorStr.includes("not supported") ||
                errorStr.includes("too many requests");

            if (isRecoverableError) {
                console.info(`[Gemini Quota Fallback] Model ${modelName} unavailable or quota reached. Automatically switching to next backup model...`);
                continue;
            } else {
                if (errorStr.includes("api_key_invalid") || error.status === 403) {
                    break;
                }
                continue;
            }
        }
    }

    console.error("All Gemini AI model fallback endpoints exhausted or failed:", lastError);
    
    const errSummary = (JSON.stringify(lastError) + (lastError?.message || '')).toLowerCase();
    if (lastError?.status === 429 || errSummary.includes("429") || errSummary.includes("resource_exhausted") || errSummary.includes("quota exceeded")) {
        return `Quota exceeded for all active Gemini API models (${availableModels.join(', ')}). Your Google AI free-tier quota pool has been temporarily exhausted across all available models. Please pause briefly or upgrade your Google AI Studio API key plan.`;
    }
    return `Sorry, I encountered an error communicating with the AI service: ${lastError?.message || "Unknown error"}. Please check your API key configuration.`;
};

/**
 * Synthesize studio-quality natural human speech using Gemini Neural TTS models.
 * Returns playable audio bytes (`audio/wav` when wrapped from PCM16 or native MIME type),
 * or `null` if unavailable so callers fall back seamlessly to browser speechSynthesis.
 *
 * @param {string} text
 * @param {{ voiceName?: string, languageCode?: string, signal?: AbortSignal }} options
 * @returns {Promise<{ bytes: Uint8Array, mimeType: string, model: string, voiceName: string } | null>}
 */
export const synthesizeHumanSpeech = async (text, { voiceName = 'Aoede', languageCode: _languageCode = 'en-US', signal } = {}) => {
    const cleaned = sanitizeTextForSpeech(deidentifyTextForAI(String(text || ''))).slice(0, 1200).trim();
    if (!cleaned) return null;

    const { apiKey } = await getSettingsAndKey();
    if (!apiKey || signal?.aborted) return null;

    const nowTs = Date.now();
    const candidates = GEMINI_TTS_MODELS.filter((m) => (failedTtsModelUntil.get(m) || 0) <= nowTs);
    const modelsToTry = (candidates.length > 0 ? candidates : GEMINI_TTS_MODELS).slice(0, 2);

    for (const model of modelsToTry) {
        if (signal?.aborted) return null;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const onOuterAbort = () => controller.abort();
        if (signal) {
            signal.addEventListener('abort', onOuterAbort, { once: true });
        }

        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                    // Send bare text only — Gemini TTS models speak every word inside contents[0].parts[0].text
                    contents: [{ parts: [{ text: cleaned }] }],
                    generationConfig: {
                        responseModalities: ['AUDIO'],
                        speechConfig: {
                            voiceConfig: {
                                prebuiltVoiceConfig: { voiceName }
                            }
                        }
                    }
                })
            });

            if (!res.ok) {
                const cooldown = res.status === 404 ? MODEL_NOT_FOUND_COOLDOWN_MS : MODEL_COOLDOWN_MS;
                failedTtsModelUntil.set(model, Date.now() + cooldown);
                console.warn(`[Gemini Neural TTS] Model ${model} returned HTTP ${res.status}, trying fallback.`);
                continue;
            }

            const payload = await res.json();
            const part = payload?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data);
            if (!part) {
                failedTtsModelUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
                continue;
            }

            const mimeType = String(part.inlineData.mimeType || 'audio/wav');
            const rawBytes = base64ToUint8Array(part.inlineData.data);
            if (rawBytes.byteLength === 0) continue;

            failedTtsModelUntil.delete(model);

            if (/wav|mpeg|mp3|ogg|mp4|webm/i.test(mimeType)) {
                return { bytes: rawBytes, mimeType, model, voiceName };
            }

            // Convert raw 16-bit PCM (audio/L16) into a playable WAV buffer
            const sampleRate = parseSampleRateFromMimeType(mimeType);
            const wavBytes = pcm16BytesToWavBytes(rawBytes, sampleRate, 1);
            return { bytes: wavBytes, mimeType: 'audio/wav', model, voiceName };
        } catch (err) {
            if (signal?.aborted) return null;
            console.warn(`[Gemini Neural TTS] Model ${model} failed:`, err?.message || err);
            failedTtsModelUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
        } finally {
            clearTimeout(timeoutId);
            if (signal) {
                signal.removeEventListener('abort', onOuterAbort);
            }
        }
    }

    return null;
};
