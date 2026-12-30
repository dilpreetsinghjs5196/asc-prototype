import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

function buildCorsHeaders(req: Request) {
  const reqOrigin = req.headers.get("Origin") ?? "";
  const allowOrigin = allowedOrigins.length === 0
    ? "*"
    : (allowedOrigins.includes(reqOrigin) ? reqOrigin : allowedOrigins[0]);
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function redactPhiText(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED-SSN]")
    .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, "[REDACTED-PHONE]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED-EMAIL]")
    .replace(/\b(?:MRN[:#\s-]*|MRN#)[A-Z0-9-]{4,16}\b/gi, "[REDACTED-MRN]")
    .replace(/\b(?:DOB|Birth\s*Date)[:\s-]*\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/gi, "[REDACTED-DOB]");
}

const MAX_PROMPT_CHARS = 32000;
const MAX_CONTEXT_CHARS = 64000;
const MAX_TRAY_COST_PROCEDURES = 15;
const MAX_TRAY_DESC_CHARS = 240;
const MAX_TRAY_SPECIALTY_CHARS = 80;
const CPT_CODE_REGEX = /^[A-Z0-9]{4,5}$/;
const TRAY_COST_DISCLAIMER =
  "AI-estimated surgical instrument tray processing/reprocessing benchmark only — NOT actual vendor invoice, contract pricing, or implant cost. Verify with sterile processing or materials management before approving.";
const ALLOWED_CONFIDENCE_LEVELS = new Set(["HIGH", "MEDIUM", "LOW"]);
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_PER_MINUTE = 25;
const userRateBuckets = new Map<string, number[]>();

function roundMoney(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

function sanitizeShortText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return redactPhiText(value).replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function parseJsonResponseText(replyText: string): any {
  let cleanJson = String(replyText || "").trim();
  if (cleanJson.includes("```json")) {
    cleanJson = cleanJson.split("```json")[1].split("```")[0].trim();
  } else if (cleanJson.includes("```")) {
    cleanJson = cleanJson.split("```")[1].split("```")[0].trim();
  }
  return JSON.parse(cleanJson);
}

function checkUserRateLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (userRateBuckets.get(userId) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_PER_MINUTE) return false;
  recent.push(now);
  userRateBuckets.set(userId, recent);
  return true;
}

serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Method not allowed" }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    // 1. Authenticate caller session via Bearer JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing authentication credentials" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: "Server authentication configuration is incomplete." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Client bound to caller's JWT for authorization checks
    const supabaseCaller = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: { user }, error: authError } = await supabaseCaller.auth.getUser();
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid or expired session" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Parse and validate input payload
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return new Response(
        JSON.stringify({ error: "Invalid request payload format" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { message, history = [], contextData = null, facilityId, mode = 'chat', procedures = null } = body;
    const isTrayCostMode = mode === "cpt-tray-cost-estimate";

    let sanitizedProcedures: Array<{ cptCode: string; description: string; specialty: string }> = [];

    if (isTrayCostMode) {
      if (!Array.isArray(procedures) || procedures.length === 0) {
        return new Response(
          JSON.stringify({ error: "procedures array is required and cannot be empty for cpt-tray-cost-estimate mode." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (procedures.length > MAX_TRAY_COST_PROCEDURES) {
        return new Response(
          JSON.stringify({ error: `Maximum ${MAX_TRAY_COST_PROCEDURES} procedures allowed per tray cost estimate request.` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const seenCodes = new Set<string>();
      for (const item of procedures) {
        if (!item || typeof item !== "object") continue;
        const cptCode = String((item as Record<string, unknown>).cptCode ?? "").trim().toUpperCase();
        if (!CPT_CODE_REGEX.test(cptCode) || seenCodes.has(cptCode)) continue;
        seenCodes.add(cptCode);
        // Zero-PHI allowlist: strictly keep only { cptCode, description, specialty }
        sanitizedProcedures.push({
          cptCode,
          description: sanitizeShortText((item as Record<string, unknown>).description, MAX_TRAY_DESC_CHARS),
          specialty: sanitizeShortText((item as Record<string, unknown>).specialty, MAX_TRAY_SPECIALTY_CHARS),
        });
      }

      if (sanitizedProcedures.length === 0) {
        return new Response(
          JSON.stringify({ error: "No valid CPT codes found (expected 4-5 alphanumeric characters)." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    } else {
      if (!message || typeof message !== "string" || message.trim().length === 0) {
        return new Response(
          JSON.stringify({ error: "Message parameter is required and cannot be empty" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (message.length > MAX_PROMPT_CHARS) {
        return new Response(
          JSON.stringify({ error: `Message exceeds maximum allowed length of ${MAX_PROMPT_CHARS} characters` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (contextData && typeof contextData === "string" && contextData.length > MAX_CONTEXT_CHARS) {
        return new Response(
          JSON.stringify({ error: `Context data exceeds maximum length of ${MAX_CONTEXT_CHARS} characters` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // 3. Verify facility authorization & RBAC permissions using elevated service client
    // Security: Reject missing facilityId instead of silently falling back to a default tenant.
    if (!facilityId || typeof facilityId !== "string" || !facilityId.trim()) {
      return new Response(
        JSON.stringify({ error: "facilityId is required for AI proxy authorization." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!checkUserRateLimit(user.id)) {
      return new Response(
        JSON.stringify({ error: "Rate limit exceeded. Please wait a minute before sending another AI request." }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const targetFacilityId = facilityId.trim();
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    const { data: membership, error: memError } = await supabaseAdmin
      .from("facility_memberships")
      .select("role, is_active")
      .eq("user_id", user.id)
      .eq("facility_id", targetFacilityId)
      .single();

    if (memError || !membership || !membership.is_active) {
      return new Response(
        JSON.stringify({ error: "Access Denied: You lack active membership for the requested facility" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const normalizedRole = String(membership.role || "").toLowerCase().trim();
    if (!normalizedRole || ["guest", "anonymous", "unauthenticated"].includes(normalizedRole)) {
      return new Response(
        JSON.stringify({ error: "Access Denied: Role is not permitted to invoke AI tools" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Zero-PHI metadata audit log (never logs prompt text, context, or API keys)
    if (isTrayCostMode) {
      console.info(JSON.stringify({
        event: "gemini_tray_cost_estimate",
        facility_id: targetFacilityId,
        user_id: user.id,
        role: normalizedRole,
        cpt_count: sanitizedProcedures.length,
        ts: new Date().toISOString()
      }));
    } else {
      console.info(JSON.stringify({
        event: "gemini_proxy_request",
        facility_id: targetFacilityId,
        user_id: user.id,
        role: normalizedRole,
        mode: mode === "cpt-coding-assistant" ? "cpt-coding-assistant" : "chat",
        prompt_chars: message.length,
        ts: new Date().toISOString()
      }));
    }

    // 4. Securely acquire master Gemini API key from server environment
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiApiKey) {
      console.error("[gemini-proxy] GEMINI_API_KEY is not configured in server environment secrets.");
      return new Response(
        JSON.stringify({ error: "Server-side AI configuration is incomplete. Contact facility administrator." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 5. Structure payload for Google Generative Language API
    let systemInstruction = "You are an intelligent clinical and operational assistant for an Ambulatory Surgery Center (ASC Manager). Be professional, concise, accurate with numerical counts, and ensure patient privacy.";
    if (mode === "cpt-coding-assistant") {
      systemInstruction = `You are an expert Certified Professional Coder (CPC) for an Ambulatory Surgery Center (ASC).
Analyze the operative documentation, extract documented surgical procedures, and suggest matching candidate CPT codes.
Do NOT invent clinical facts or procedures not documented. If laterality, approach, or anatomical compartment is ambiguous, include it in "warnings".
Return ONLY valid JSON matching this exact structure:
{
  "candidates": [
    {
      "code": "29881",
      "cpt_code": "29881",
      "description": "Arthroscopy, knee, surgical; with meniscectomy (medial or lateral)",
      "confidence": 0.95,
      "confidence_score": 0.95,
      "documentation_excerpt": "verbatim text excerpt from note supporting procedure",
      "clinical_rationale": "why this CPT code matches the surgical technique",
      "suggested_modifiers": ["RT"],
      "suggested_laterality": "RIGHT",
      "warnings": []
    }
  ]
}`;
    }
    if (isTrayCostMode) {
      systemInstruction = `You are a US Ambulatory Surgery Center (ASC) sterile processing and perioperative supply chain cost benchmark analyst.
Estimate the typical reusable surgical instrument tray reprocessing/sterilization and standard tray cost (in USD) for each provided CPT code.
Do NOT include implantable hardware, major capital equipment depreciation, anesthesia/medication costs, or surgeon/facility fees.
Return ONLY valid JSON matching this exact structure:
{
  "estimates": [
    {
      "cptCode": "29881",
      "trayCost": 185.00,
      "lowEstimate": 130.00,
      "highEstimate": 250.00,
      "confidence": "MEDIUM",
      "rationale": "Brief explanation of typical instrument tray(s) and reprocessing complexity.",
      "items": [
        { "name": "Arthroscopy basic instrument tray", "estimatedCost": 110.00 }
      ]
    }
  ]
}
Every numeric cost must be a non-negative finite number in USD. confidence must be HIGH, MEDIUM, or LOW.`;
    }

    let formattedContents = [];
    let generationConfig: Record<string, unknown> = {
      temperature: 0.2,
      maxOutputTokens: 2048
    };

    if (isTrayCostMode) {
      const trayPrompt = [
        "Estimate ASC surgical instrument tray costs (USD) for ONLY the following CPT procedures.",
        "Respond with strict JSON matching the required schema.",
        JSON.stringify({ procedures: sanitizedProcedures })
      ].join("\n\n");

      formattedContents = [{
        role: "user",
        parts: [{ text: trayPrompt }]
      }];
      generationConfig = {
        temperature: 0.1,
        maxOutputTokens: 2048,
        responseMimeType: "application/json"
      };
    } else {
      let fullPrompt = redactPhiText(message);
      if (contextData) {
        const safeContext = redactPhiText(typeof contextData === "string" ? contextData : JSON.stringify(contextData));
        fullPrompt = `[ASC Operational Database Context]:\n${safeContext}\n\n[User Inquery]:\n${fullPrompt}`;
      }

      // Format chat turns if history provided
      if (Array.isArray(history) && history.length > 0) {
        for (const msg of history.slice(-10)) { // limit to last 10 turns
          if (msg && msg.text) {
            formattedContents.push({
              role: msg.role === 'user' ? 'user' : 'model',
              parts: [{ text: redactPhiText(String(msg.text)).slice(0, MAX_PROMPT_CHARS) }]
            });
          }
        }
      }
      formattedContents.push({
        role: 'user',
        parts: [{ text: fullPrompt }]
      });
    }

    const googleEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`;

    const googleResponse = await fetch(googleEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: formattedContents,
        generationConfig
      })
    });

    if (!googleResponse.ok) {
      const errStatus = googleResponse.status;
      console.warn(`[gemini-proxy] Upstream Google API returned status ${errStatus} (body omitted to prevent sensitive data logging)`);

      if (errStatus === 429) {
        return new Response(
          JSON.stringify({ error: "Upstream Google AI quota pool is temporarily exhausted. Please retry shortly." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ error: "AI communication error with upstream provider." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const data = await googleResponse.json();
    const replyText = data.candidates?.[0]?.content?.parts?.[0]?.text || "No response generated by AI model.";

    if (isTrayCostMode) {
      let parsed: any = null;
      try {
        parsed = parseJsonResponseText(replyText);
      } catch (parseErr) {
        console.warn("[gemini-proxy] JSON parse error for cpt-tray-cost-estimate:", parseErr);
        return new Response(
          JSON.stringify({
            success: false,
            error: "AI returned an invalid JSON format for tray cost estimates.",
            disclaimer: TRAY_COST_DISCLAIMER
          }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const rawEstimates = Array.isArray(parsed?.estimates) ? parsed.estimates : [];
      const allowedCodeSet = new Set(sanitizedProcedures.map((p) => p.cptCode));
      const seenEstimateCodes = new Set<string>();
      const estimatedAt = new Date().toISOString();
      const estimates = [];

      for (const raw of rawEstimates) {
        if (!raw || typeof raw !== "object") continue;
        const cptCode = String(raw.cptCode ?? raw.cpt_code ?? "").trim().toUpperCase();
        if (!CPT_CODE_REGEX.test(cptCode) || !allowedCodeSet.has(cptCode) || seenEstimateCodes.has(cptCode)) {
          continue;
        }
        seenEstimateCodes.add(cptCode);

        const trayCost = roundMoney(raw.trayCost ?? raw.tray_cost);
        const lowCandidate = roundMoney(raw.lowEstimate ?? raw.low_estimate ?? trayCost);
        const highCandidate = roundMoney(raw.highEstimate ?? raw.high_estimate ?? trayCost);
        const lowEstimate = Math.min(lowCandidate, trayCost);
        const highEstimate = Math.max(highCandidate, trayCost);
        const rawConfidence = String(raw.confidence ?? "LOW").trim().toUpperCase();
        const confidence = ALLOWED_CONFIDENCE_LEVELS.has(rawConfidence) ? rawConfidence : "LOW";
        const rationale = sanitizeShortText(raw.rationale, 500);
        const items = Array.isArray(raw.items)
          ? raw.items
              .filter((it: any) => it && typeof it === "object")
              .slice(0, 12)
              .map((it: any) => ({
                name: sanitizeShortText(it.name, 140) || "Surgical tray component",
                estimatedCost: roundMoney(it.estimatedCost ?? it.estimated_cost ?? it.cost),
              }))
          : [];

        estimates.push({
          cptCode,
          trayCost,
          lowEstimate,
          highEstimate,
          confidence,
          rationale,
          items,
          source: "AI_ESTIMATED",
          disclaimer: TRAY_COST_DISCLAIMER,
          estimatedAt,
        });
      }

      if (estimates.length === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "AI response did not contain valid tray cost estimates for the requested CPT codes.",
            disclaimer: TRAY_COST_DISCLAIMER
          }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          source: "AI_ESTIMATED",
          disclaimer: TRAY_COST_DISCLAIMER,
          estimatedAt,
          estimates
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (mode === "cpt-coding-assistant") {
      let parsed = null;
      try {
        parsed = parseJsonResponseText(replyText);
      } catch (parseErr) {
        console.warn("[gemini-proxy] JSON parse error for cpt-coding-assistant:", parseErr);
      }
      return new Response(
        JSON.stringify({
          success: true,
          candidates: parsed?.candidates || [],
          raw: replyText
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Return sanitized text output — never exposing internal secrets
    return new Response(
      JSON.stringify({ text: replyText }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (err: any) {
    console.error("[gemini-proxy] Unhandled exception:", err?.message || err);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred while processing your AI request." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
