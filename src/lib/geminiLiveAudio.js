/**
 * Real-Time Full-Duplex Gemini Live Native Audio Client (BidiGenerateContent WebSocket).
 *
 * Features:
 * - True bidirectional streaming: microphone streams continuously at 16kHz PCM16
 *   with hardware echo cancellation even while Assistant SHA is speaking.
 * - Native mid-reply voice interruption (`START_OF_ACTIVITY_INTERRUPTS`):
 *   stops & flushes scheduled 24kHz audio buffers the instant the user speaks.
 * - Automatic model fallback across GEMINI_LIVE_AUDIO_MODELS.
 * - Live input & output transcription events synced back to chat history.
 */
import { GEMINI_LIVE_AUDIO_MODELS } from './gemini.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import { stripVisionImageFromToolResult } from '../services/sisLiveAgentBridge.js';
import {
  base64ToUint8Array,
  uint8ArrayToBase64,
  downsampleFloat32ToPcm16,
  pcm16BytesToFloat32
} from '../utils/assistantSpeech.js';

const MAX_LIVE_TOOL_CALLS_PER_BATCH = 4;
const LIVE_MAX_TOOL_RESPONSE_CHARS = 24000;
const LIVE_SETUP_TIMEOUT_MS = 7500;
const LIVE_KEEPALIVE_INTERVAL_MS = 4000;
const LIVE_MIC_PERMISSION_TIMEOUT_MS = 12000;
const LIVE_AUDIO_RESUME_TIMEOUT_MS = 3000;
const LIVE_DEFAULT_TOOL_TIMEOUT_MS = 28000;
const LIVE_SIS_BATCH_TOOL_TIMEOUT_MS = 180000;
const LIVE_TIMEOUT_COOLDOWN_MS = 2 * 60 * 1000;
const LIVE_ERROR_COOLDOWN_MS = 10 * 60 * 1000;
const SILENT_KEEPALIVE_B64 = uint8ArrayToBase64(new Uint8Array(640)); // 20ms of silent 16kHz PCM16
let lastWorkingLiveModel = null;
const failedLiveModelUntil = new Map();

const withTimeout = (promise, ms, label = 'Operation') => {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
};

const getLiveToolTimeoutMs = (toolName = '') => {
  const n = String(toolName || '').toLowerCase();
  if (/extract_sis|ledger_batch|capture_sis_tracker|check_sis_date_data|compare_sis_vs_asc_date|verify_surgical_cases_against_sis/.test(n)) return LIVE_SIS_BATCH_TOOL_TIMEOUT_MS;
  return LIVE_DEFAULT_TOOL_TIMEOUT_MS;
};

const LIVE_WS_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const INPUT_TARGET_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

/**
 * Create and start a full-duplex Gemini Live Voice session.
 * Call `unlockOutputAudio()` synchronously inside the user click gesture before awaiting `start()`.
 */
export function createGeminiLiveSession({
  apiKey,
  voiceName = 'Aoede',
  languageCode = 'en-US',
  systemInstruction = '',
  models = GEMINI_LIVE_AUDIO_MODELS,
  tools = null,
  resumeHandle = null,
  onToolCall = null,
  onStatus,
  onSpeakingChange,
  onInputTranscript,
  onOutputTranscript,
  onTurnComplete,
  onInterrupted,
  onError,
  onClose,
  onReady,
  onResumeHandle,
  onGoAway,
  onToolResultOrphaned
} = {}) {
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const cancelledToolIds = new Set();
  let activeResumeHandle = typeof resumeHandle === 'string' && resumeHandle.trim() ? resumeHandle.trim() : null;
  let goAwayFired = false;
  let closed = false;
  let muted = false;
  let connected = false;
  let activeModel = null;
  let ws = null;
  let micStream = null;
  let inputCtx = null;
  let inputSource = null;
  let processorNode = null;
  let silentGainNode = null;
  let outputCtx = null;
  let activeSources = [];
  let nextPlayTime = 0;
  let speaking = false;
  let turnUserText = '';
  let turnBotText = '';
  let chunksSent = 0;
  let chunksReceived = 0;
  let interruptedCount = 0;
  let toolCallsExecuted = 0;
  let activeToolCalls = 0;
  let keepaliveTimer = null;
  let postToolWatchdogTimer = null;

  const clearPostToolWatchdog = () => {
    if (postToolWatchdogTimer) {
      clearTimeout(postToolWatchdogTimer);
      postToolWatchdogTimer = null;
    }
  };

  const armPostToolWatchdog = (socket) => {
    clearPostToolWatchdog();
    postToolWatchdogTimer = setTimeout(() => {
      postToolWatchdogTimer = null;
      if (closed || !connected || ws !== socket || speaking || activeToolCalls > 0) return;
      if (onStatus) {
        onStatus(muted ? 'Paused (Muted)' : '🟢 Live Connected — Speak anytime');
      }
    }, 18000);
  };

  const stopKeepalive = () => {
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
  };

  const startKeepalive = () => {
    stopKeepalive();
    keepaliveTimer = setInterval(() => {
      if (closed || !connected || !ws || ws.readyState !== WebSocket.OPEN) return;
      // Only send silent keepalive frames when the mic pipeline is intentionally paused
      // (during long SIS tool calls or while muted) so server/proxies never drop the socket.
      if (activeToolCalls === 0 && !muted) return;
      try {
        ws.send(JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: `audio/pcm;rate=${INPUT_TARGET_SAMPLE_RATE}`,
              data: SILENT_KEEPALIVE_B64
            }
          }
        }));
      } catch (err) {
        console.debug('[Gemini Live Audio] Keepalive notice:', err);
      }
    }, LIVE_KEEPALIVE_INTERVAL_MS);
  };

  const compactLiveToolValue = (val, depth = 0, key = '') => {
    if (val == null || typeof val === 'number' || typeof val === 'boolean') return val;
    if (typeof val === 'string') return val.length > 600 ? `${val.slice(0, 600)}…` : val;
    if (depth >= 5) return '[truncated]';
    if (Array.isArray(val)) {
      const cap = (depth <= 1 || key === 'caseFindings' || key === 'days') ? 45 : 12;
      const sliced = val.slice(0, cap).map((item) => compactLiveToolValue(item, depth + 1, ''));
      if (val.length > cap) {
        sliced.push(`… (${val.length - cap} more omitted for live voice)`);
      }
      return sliced;
    }
    if (typeof val === 'object') {
      const out = {};
      const entries = Object.entries(val);
      for (const [k, v] of entries.slice(0, 32)) {
        out[k] = compactLiveToolValue(v, depth + 1, k);
      }
      return out;
    }
    return String(val);
  };

  const toPlainToolResponse = (result) => {
    const { cleanResult } = stripVisionImageFromToolResult(result);
    if (cleanResult && typeof cleanResult === 'object' && !Array.isArray(cleanResult)) {
      try {
        const plain = JSON.parse(JSON.stringify(cleanResult));
        const rawStr = JSON.stringify(plain);
        if (rawStr.length <= LIVE_MAX_TOOL_RESPONSE_CHARS) return plain;
        const compacted = compactLiveToolValue(plain, 0);
        const compactStr = JSON.stringify(compacted);
        if (compactStr.length <= LIVE_MAX_TOOL_RESPONSE_CHARS) return compacted;
        return {
          ok: Boolean(plain.ok),
          summary: String(plain.summary || 'Completed').slice(0, 2000),
          truncatedForLiveVoice: true,
          ...(plain.data?.verdict ? { verdict: plain.data.verdict } : {}),
          ...(plain.data?.totals ? { totals: plain.data.totals } : {}),
          ...(plain.data?.status ? { status: plain.data.status } : {}),
          ...(plain.data?.error ? { error: String(plain.data.error).slice(0, 400) } : {})
        };
      } catch {
        return { ok: Boolean(cleanResult.ok), summary: String(cleanResult.summary || 'Completed') };
      }
    }
    return { result: cleanResult == null ? null : String(cleanResult).slice(0, 2000) };
  };

  const updateTelemetry = (extra = {}) => {
    if (typeof window === 'undefined') return;
    window.__assistantShaLive = {
      engine: 'gemini-live-bidi-audio',
      model: activeModel,
      voiceName,
      languageCode,
      connected,
      muted,
      speaking,
      chunksSent,
      chunksReceived,
      interruptedCount,
      toolsEnabled: hasTools,
      toolCallsExecuted,
      ...extra
    };
  };

  const setSpeaking = (next) => {
    if (speaking === next) return;
    speaking = next;
    updateTelemetry();
    if (onSpeakingChange) onSpeakingChange(next);
  };

  const ensureOutputCtx = () => {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!outputCtx || outputCtx.state === 'closed') {
      outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
    }
    return outputCtx;
  };

  const unlockOutputAudio = () => {
    const ctx = ensureOutputCtx();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };

  const flushPlayback = () => {
    const sources = activeSources;
    activeSources = [];
    for (const src of sources) {
      try {
        src.onended = null;
        src.stop(0);
        src.disconnect();
      } catch { /* already ended */ }
    }
    if (outputCtx && outputCtx.state !== 'closed') {
      nextPlayTime = outputCtx.currentTime;
    } else {
      nextPlayTime = 0;
    }
    setSpeaking(false);
  };

  const schedulePcmChunk = (base64Pcm, mimeType = '') => {
    const ctx = ensureOutputCtx();
    if (!ctx || closed) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const rateMatch = String(mimeType || '').match(/rate\s*=\s*(\d{4,6})/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : OUTPUT_SAMPLE_RATE;

    const pcmBytes = base64ToUint8Array(base64Pcm);
    const floatData = pcm16BytesToFloat32(pcmBytes);
    if (floatData.length === 0) return;

    const buffer = ctx.createBuffer(1, floatData.length, sampleRate);
    buffer.getChannelData(0).set(floatData);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTime);
    nextPlayTime = startAt + buffer.duration;

    activeSources.push(source);
    chunksReceived++;
    setSpeaking(true);

    source.onended = () => {
      activeSources = activeSources.filter((s) => s !== source);
      try { source.disconnect(); } catch { /* ignore */ }
      if (activeSources.length === 0) {
        setSpeaking(false);
      }
    };

    try {
      source.start(startAt);
    } catch (err) {
      activeSources = activeSources.filter((s) => s !== source);
      try { source.disconnect(); } catch { /* ignore */ }
      if (activeSources.length === 0) {
        setSpeaking(false);
      }
      console.warn('[Gemini Live Audio] Buffer start notice:', err);
    }
  };

  const flushTurnHistory = () => {
    const u = turnUserText.trim();
    const b = turnBotText.trim();
    turnUserText = '';
    turnBotText = '';
    if ((u || b) && onTurnComplete) {
      onTurnComplete({ userText: u, botText: b });
    }
  };

  const stopMicPipeline = () => {
    if (processorNode) {
      try {
        processorNode.onaudioprocess = null;
        processorNode.disconnect();
      } catch { /* ignore */ }
      processorNode = null;
    }
    if (silentGainNode) {
      try { silentGainNode.disconnect(); } catch { /* ignore */ }
      silentGainNode = null;
    }
    if (inputSource) {
      try { inputSource.disconnect(); } catch { /* ignore */ }
      inputSource = null;
    }
    if (micStream) {
      try {
        micStream.getTracks().forEach((t) => t.stop());
      } catch { /* ignore */ }
      micStream = null;
    }
    if (inputCtx) {
      try {
        if (inputCtx.state !== 'closed') inputCtx.close();
      } catch { /* ignore */ }
      inputCtx = null;
    }
  };

  const startMicPipeline = async () => {
    if (closed) return;
    if (!navigator?.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture is not supported in this browser.');
    }

    micStream = await withTimeout(
      navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        }
      }),
      LIVE_MIC_PERMISSION_TIMEOUT_MS,
      'Microphone permission'
    );

    if (closed) {
      stopMicPipeline();
      return;
    }

    micStream.getAudioTracks().forEach((track) => {
      track.onended = () => {
        if (!closed && onStatus) {
          onStatus('No Microphone — audio track ended');
        }
      };
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    inputCtx = new AudioCtx();
    inputCtx.onstatechange = () => {
      if (!closed && inputCtx && inputCtx.state === 'suspended') {
        inputCtx.resume().catch(() => {});
      }
    };
    if (inputCtx.state === 'suspended') {
      await withTimeout(inputCtx.resume(), LIVE_AUDIO_RESUME_TIMEOUT_MS, 'AudioContext resume').catch(() => {});
    }

    inputSource = inputCtx.createMediaStreamSource(micStream);
    // 2048 samples (~42ms at 48kHz) balances low interruption latency with minimal CPU overhead
    processorNode = inputCtx.createScriptProcessor(2048, 1, 1);
    silentGainNode = inputCtx.createGain();
    silentGainNode.gain.value = 0;

    processorNode.onaudioprocess = (ev) => {
      if (closed || muted || activeToolCalls > 0 || !connected || !ws || ws.readyState !== WebSocket.OPEN) return;
      const inputData = ev.inputBuffer.getChannelData(0);
      const pcm16 = downsampleFloat32ToPcm16(inputData, inputCtx.sampleRate, INPUT_TARGET_SAMPLE_RATE);
      if (pcm16.length === 0) return;

      const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
      const b64 = uint8ArrayToBase64(bytes);
      try {
        ws.send(JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: `audio/pcm;rate=${INPUT_TARGET_SAMPLE_RATE}`,
              data: b64
            }
          }
        }));
        chunksSent++;
        if (chunksSent === 1 || chunksSent % 25 === 0) {
          updateTelemetry();
        }
      } catch (sendErr) {
        console.debug('[Gemini Live Audio] Mic send notice:', sendErr);
      }
    };

    inputSource.connect(processorNode);
    processorNode.connect(silentGainNode);
    silentGainNode.connect(inputCtx.destination);
  };

  const connectWithModel = (model, handleOverride = undefined) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new Error('Session closed'));
      let settled = false;
      const effectiveHandle = handleOverride === undefined ? activeResumeHandle : handleOverride;
      activeModel = model;
      updateTelemetry();

      const socket = new WebSocket(`${LIVE_WS_ENDPOINT}?key=${encodeURIComponent(apiKey)}`);
      ws = socket;

      const setupTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.onopen = null;
          socket.onmessage = null;
          socket.onerror = null;
          socket.onclose = null;
          try { socket.close(); } catch { /* ignore */ }
          reject(new Error(`Setup timeout for ${model}`));
        }
      }, LIVE_SETUP_TIMEOUT_MS);

      socket.onopen = () => {
        if (closed) {
          clearTimeout(setupTimer);
          try { socket.close(); } catch { /* ignore */ }
          return;
        }
        try {
          socket.send(JSON.stringify({
            setup: {
              model: `models/${model}`,
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName }
                  }
                }
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              contextWindowCompression: {
                slidingWindow: {}
              },
              sessionResumption: effectiveHandle ? { handle: effectiveHandle } : {},
              realtimeInputConfig: {
                automaticActivityDetection: {
                  disabled: false,
                  prefixPaddingMs: 120,
                  silenceDurationMs: 450
                },
                activityHandling: 'START_OF_ACTIVITY_INTERRUPTS'
              },
              systemInstruction: {
                parts: [{ text: systemInstruction }]
              },
              ...(hasTools ? { tools: [{ functionDeclarations: tools }] } : {})
            }
          }));
        } catch (sendErr) {
          if (!settled) {
            settled = true;
            clearTimeout(setupTimer);
            try { socket.close(); } catch { /* ignore */ }
            reject(new Error(`Setup send failed for ${model}: ${sendErr?.message || sendErr}`));
          }
        }
      };

      socket.onmessage = async (ev) => {
        if (closed || ws !== socket) return;
        let msg;
        try {
          const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
          msg = JSON.parse(raw);
        } catch (parseErr) {
          console.debug('[Gemini Live Audio] Parse notice:', parseErr);
          return;
        }

        if (msg.setupComplete && !settled) {
          clearTimeout(setupTimer);
          settled = true;
          connected = true;
          updateTelemetry();
          resolve(model);
          return;
        }

        if (msg.sessionResumptionUpdate) {
          const upd = msg.sessionResumptionUpdate;
          if (upd.resumable && typeof upd.newHandle === 'string' && upd.newHandle.trim()) {
            activeResumeHandle = upd.newHandle.trim();
            if (typeof onResumeHandle === 'function') {
              try { onResumeHandle(activeResumeHandle); } catch { /* ignore */ }
            }
          }
        }

        if (msg.goAway && !goAwayFired) {
          goAwayFired = true;
          const timeLeft = msg.goAway.timeLeft || null;
          console.info(`[Gemini Live Audio] Server goAway received (timeLeft=${timeLeft || 'soon'})`);
          if (typeof onGoAway === 'function') {
            try { onGoAway({ timeLeft, resumeHandle: activeResumeHandle }); } catch { /* ignore */ }
          }
        }

        if (Array.isArray(msg.toolCallCancellation?.ids)) {
          if (cancelledToolIds.size > 64) cancelledToolIds.clear();
          for (const cancelId of msg.toolCallCancellation.ids) {
            if (cancelId != null) cancelledToolIds.add(String(cancelId));
          }
        }

        if (Array.isArray(msg.toolCall?.functionCalls) && msg.toolCall.functionCalls.length > 0) {
          activeToolCalls += 1;
          clearPostToolWatchdog();
          if (onStatus && !closed) onStatus('⚙️ Running tool...');
          const functionResponses = [];
          try {
            const allCalls = msg.toolCall.functionCalls;
            const batchCalls = allCalls.slice(0, MAX_LIVE_TOOL_CALLS_PER_BATCH);
            const overflowCalls = allCalls.slice(MAX_LIVE_TOOL_CALLS_PER_BATCH);
            for (const fc of batchCalls) {
              const callId = fc?.id != null ? String(fc.id) : null;
              if (callId && cancelledToolIds.has(callId)) continue;

              let toolResult;
              if (typeof onToolCall === 'function') {
                try {
                  toolResult = await withTimeout(
                    Promise.resolve().then(() => onToolCall(fc?.name, fc?.args || {})),
                    getLiveToolTimeoutMs(fc?.name),
                    `Tool "${fc?.name}"`
                  );
                } catch (toolErr) {
                  const safeErrMsg = deidentifyTextForAI(String(toolErr?.message || 'Unexpected error'));
                  console.warn(`[Gemini Live Audio] Tool ${fc?.name} failed:`, safeErrMsg);
                  toolResult = {
                    ok: false,
                    summary: `Tool "${fc?.name}" failed: ${safeErrMsg}`
                  };
                }
              } else {
                toolResult = { ok: false, summary: 'Tool handler is not configured.' };
              }

              if (closed || (callId && cancelledToolIds.has(callId))) continue;
              toolCallsExecuted++;
              updateTelemetry();
              functionResponses.push({
                ...(fc?.id != null ? { id: fc.id } : {}),
                name: fc?.name,
                response: toPlainToolResponse(toolResult)
              });
            }

            // Always answer overflow calls so Gemini Live never deadlocks waiting for missing callIds
            for (const fc of overflowCalls) {
              const callId = fc?.id != null ? String(fc.id) : null;
              if (callId && cancelledToolIds.has(callId)) continue;
              functionResponses.push({
                ...(fc?.id != null ? { id: fc.id } : {}),
                name: fc?.name,
                response: { ok: false, summary: `Skipped: max ${MAX_LIVE_TOOL_CALLS_PER_BATCH} tool calls per batch.` }
              });
            }

            let sentOk = false;
            if (!closed && ws === socket && socket.readyState === WebSocket.OPEN && functionResponses.length > 0) {
              try {
                socket.send(JSON.stringify({ toolResponse: { functionResponses } }));
                sentOk = true;
                armPostToolWatchdog(socket);
              } catch (sendErr) {
                console.warn('[Gemini Live Audio] Tool response send notice:', sendErr?.message || sendErr);
              }
            }
            if (!sentOk && functionResponses.length > 0 && typeof onToolResultOrphaned === 'function') {
              // Socket closed or send failed while tool was running — rescue results for chat history.
              for (const fr of functionResponses) {
                try {
                  onToolResultOrphaned({ name: fr.name, response: fr.response });
                } catch { /* ignore */ }
              }
            }
          } finally {
            activeToolCalls = Math.max(0, activeToolCalls - 1);
            if (activeToolCalls === 0 && !closed && connected && !speaking && onStatus) {
              onStatus(muted ? 'Paused (Muted)' : '🟢 Live Connected — Speak anytime');
            }
          }
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          interruptedCount++;
          flushPlayback();
          flushTurnHistory();
          updateTelemetry();
          if (onInterrupted) onInterrupted();
          if (onStatus) onStatus('🟢 Listening (Interrupted)...');
        }

        if (sc.inputTranscription?.text) {
          const piece = sc.inputTranscription.text;
          turnUserText += piece;
          if (onInputTranscript) onInputTranscript(turnUserText.trim(), piece);
        }

        if (sc.outputTranscription?.text) {
          const piece = sc.outputTranscription.text;
          turnBotText += piece;
          if (onOutputTranscript) onOutputTranscript(turnBotText.trim(), piece);
          if (onStatus && !muted) onStatus('🔊 Speaking (interrupt anytime)...');
        }

        if (sc.modelTurn?.parts) {
          for (const part of sc.modelTurn.parts) {
            if (part?.inlineData?.data) {
              schedulePcmChunk(part.inlineData.data, part.inlineData.mimeType || 'audio/pcm;rate=24000');
            }
          }
        }

        if (sc.turnComplete) {
          clearPostToolWatchdog();
          flushTurnHistory();
          if (cancelledToolIds.size > 64) cancelledToolIds.clear();
          if (onStatus && !closed && activeSources.length === 0) {
            onStatus(muted ? 'Paused (Muted)' : '🟢 Live Connected — Speak anytime');
          }
        }
      };

      socket.onerror = () => {
        if (!settled) {
          clearTimeout(setupTimer);
          settled = true;
          reject(new Error(`WebSocket error on ${model}`));
        }
      };

      socket.onclose = (ev) => {
        clearTimeout(setupTimer);
        if (!settled) {
          settled = true;
          reject(new Error(`Closed during setup (${ev.code}): ${ev.reason || model}`));
          return;
        }
        if (ws === socket) {
          connected = false;
          activeToolCalls = 0;
          clearPostToolWatchdog();
          stopKeepalive();
          flushTurnHistory();
          updateTelemetry();
          if (!closed) {
            console.warn(`[Gemini Live Audio] WebSocket closed unexpectedly (code=${ev?.code ?? 'unknown'}, reason="${ev?.reason || ''}")`);
            stopMicPipeline();
            flushPlayback();
            if (onClose) onClose(ev);
          }
        }
      };
    });

  const start = async () => {
    if (!apiKey) throw new Error('Gemini API key not configured for Live Audio.');
    unlockOutputAudio();
    if (onStatus) onStatus('Connecting Live Audio...');

    // Verify microphone first so permission issues fail fast with clear messaging
    await startMicPipeline();

    let lastErr = null;
    const now = Date.now();
    const baseModels = (lastWorkingLiveModel && models.includes(lastWorkingLiveModel))
      ? [lastWorkingLiveModel, ...models.filter((m) => m !== lastWorkingLiveModel)]
      : models;
    const availableModels = baseModels.filter((m) => (failedLiveModelUntil.get(m) || 0) <= now);
    const orderedModels = availableModels.length > 0 ? availableModels : baseModels;
    for (const model of orderedModels) {
      if (closed) return null;
      try {
        try {
          await connectWithModel(model);
        } catch (firstErr) {
          // If a stale sessionResumption handle was rejected during setup, retry cleanly without it.
          if (activeResumeHandle && !closed) {
            console.warn(`[Gemini Live Audio] Resumption handle rejected on ${model}, retrying fresh session:`, firstErr?.message || firstErr);
            activeResumeHandle = null;
            if (typeof onResumeHandle === 'function') {
              try { onResumeHandle(null); } catch { /* ignore */ }
            }
            await connectWithModel(model, null);
          } else {
            throw firstErr;
          }
        }
        failedLiveModelUntil.delete(model);
        lastWorkingLiveModel = model;
        startKeepalive();
        if (onStatus && !closed) {
          onStatus('🟢 Live Connected — Speak anytime');
        }
        if (onReady && !closed) {
          onReady({ model, voiceName });
        }
        return model;
      } catch (err) {
        lastErr = err;
        const isTimeout = /timeout/i.test(String(err?.message || ''));
        failedLiveModelUntil.set(model, Date.now() + (isTimeout ? LIVE_TIMEOUT_COOLDOWN_MS : LIVE_ERROR_COOLDOWN_MS));
        console.warn(`[Gemini Live Audio] Model ${model} failed, trying fallback:`, err?.message || err);
      }
    }

    stopMicPipeline();
    const finalErr = lastErr || new Error('All Gemini Live Audio models failed to connect.');
    if (onError) onError(finalErr);
    throw finalErr;
  };

  const setMuted = (nextMuted) => {
    muted = Boolean(nextMuted);
    updateTelemetry();
    if (onStatus && connected && !closed) {
      onStatus(muted ? 'Paused (Muted)' : (speaking ? '🔊 Speaking (interrupt anytime)...' : '🟢 Live Connected — Speak anytime'));
    }
  };

  const interrupt = () => {
    flushPlayback();
    flushTurnHistory();
    if (onInterrupted) onInterrupted();
    if (onStatus && connected && !closed && !muted) {
      onStatus('🟢 Listening...');
    }
  };

  const sendTextTurn = (text) => {
    const clean = String(text || '').trim();
    if (!clean || !ws || ws.readyState !== WebSocket.OPEN) return false;
    flushPlayback();
    turnUserText = clean;
    turnBotText = '';
    if (onInputTranscript) onInputTranscript(clean, clean);
    try {
      ws.send(JSON.stringify({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: clean }] }],
          turnComplete: true
        }
      }));
      armPostToolWatchdog(ws);
      return true;
    } catch (sendErr) {
      console.warn('[Gemini Live Audio] sendTextTurn notice:', sendErr?.message || sendErr);
      return false;
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    connected = false;
    activeToolCalls = 0;
    clearPostToolWatchdog();
    stopKeepalive();
    stopMicPipeline();
    flushPlayback();
    flushTurnHistory();
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch { /* ignore */ }
      ws = null;
    }
    if (outputCtx) {
      try {
        if (outputCtx.state !== 'closed') outputCtx.close();
      } catch { /* ignore */ }
      outputCtx = null;
    }
    updateTelemetry({ connected: false, speaking: false });
  };

  return {
    start,
    unlockOutputAudio,
    setMuted,
    interrupt,
    sendTextTurn,
    getResumeHandle: () => activeResumeHandle,
    close
  };
}
