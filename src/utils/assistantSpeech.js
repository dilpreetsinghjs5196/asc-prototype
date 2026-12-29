/**
 * Pure speech-synthesis helper utilities for Assistant SHA.
 * Designed to avoid Chrome Windows Web Speech API bugs:
 * - markdown symbols read aloud
 * - long utterances (> ~200 chars / 15s) freezing mid-speech
 * - mismatched utterance.lang vs voice.lang silencing playback
 */

/**
 * Strip markdown formatting and normalize text for natural spoken playback.
 * @param {string} rawText
 * @returns {string}
 */
export function sanitizeTextForSpeech(rawText) {
  if (typeof rawText !== 'string') return '';
  return rawText
    // Convert markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:|#)[^)]*\)/gi, '$1')
    // Remove code fences and inline backticks
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    // Remove markdown headings / blockquote markers / list bullets at line starts
    .replace(/^\s{0,3}(?:#{1,6}|>+)\s*/gm, '')
    .replace(/^\s*[-*•+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    // Remove emphasis/strikethrough/table pipe symbols
    .replace(/[*_~|]+/g, ' ')
    // Turn line breaks into sentence pauses where missing punctuation
    .replace(/([a-zA-Z0-9%)])\s*\n+\s*/g, '$1. ')
    .replace(/\n+/g, ' ')
    // Collapse repeated spaces and punctuation
    .replace(/\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Split spoken text into natural sentence/clause chunks below maxChars
 * so Chromium does not stall long utterances at ~15 seconds.
 * @param {string} text
 * @param {number} maxChars
 * @returns {string[]}
 */
export function chunkTextForSpeech(text, maxChars = 190) {
  const cleaned = sanitizeTextForSpeech(text);
  if (!cleaned) return [];
  const limit = Math.max(40, Number(maxChars) || 190);
  if (cleaned.length <= limit) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const chunks = [];
  let current = '';

  const pushLongSegment = (segment) => {
    const parts = segment.match(/[^,;:]+[,;:]*\s*/g) || [segment];
    for (const part of parts) {
      const trimmedPart = part.trim();
      if (!trimmedPart) continue;
      if (trimmedPart.length <= limit) {
        if (!current) {
          current = trimmedPart;
        } else if ((current.length + 1 + trimmedPart.length) <= limit) {
          current = `${current} ${trimmedPart}`;
        } else {
          chunks.push(current);
          current = trimmedPart;
        }
      } else {
        // Hard word split only when a single clause exceeds limit
        const words = trimmedPart.split(/\s+/);
        for (const word of words) {
          if (!current) {
            current = word;
          } else if ((current.length + 1 + word.length) <= limit) {
            current = `${current} ${word}`;
          } else {
            chunks.push(current);
            current = word;
          }
        }
      }
    }
  };

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    if (sentence.length > limit) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushLongSegment(sentence);
    } else if (!current) {
      current = sentence;
    } else if ((current.length + 1 + sentence.length) <= limit) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      current = sentence;
    }
  }

  if (current) {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Prebuilt Gemini neural human voices exposed in Assistant SHA.
 */
export const ASSISTANT_HUMAN_VOICES = [
  { id: 'Aoede', label: 'Aoede (Warm Female)' },
  { id: 'Kore', label: 'Kore (Clear Female)' },
  { id: 'Zephyr', label: 'Zephyr (Natural Female)' },
  { id: 'Puck', label: 'Puck (Friendly Male)' },
  { id: 'Charon', label: 'Charon (Calm Male)' }
];

const LEGACY_ROBOTIC_VOICE_PATTERN = /\b(david|mark|zira|hazel|susan|george|heera|ravi)\b/i;

/**
 * Parse sample rate (Hz) from an audio MIME type like `audio/L16;codec=pcm;rate=24000`.
 * @param {string} mimeType
 * @returns {number}
 */
export function parseSampleRateFromMimeType(mimeType) {
  const match = String(mimeType || '').match(/rate\s*=\s*(\d{4,6})/i);
  const parsed = match ? Number(match[1]) : 24000;
  return Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000 ? parsed : 24000;
}

/**
 * Decode a base64 string into a Uint8Array (browser + Node compatible).
 * @param {string} base64
 * @returns {Uint8Array}
 */
export function base64ToUint8Array(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

/**
 * Encode a Uint8Array to base64 in chunks (browser + Node compatible).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function uint8ArrayToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  if (arr.byteLength === 0) return '';
  if (typeof btoa === 'function') {
    const CHUNK = 0x8000;
    let binary = '';
    for (let i = 0; i < arr.byteLength; i += CHUNK) {
      binary += String.fromCharCode.apply(null, arr.subarray(i, i + CHUNK));
    }
    return btoa(binary);
  }
  return Buffer.from(arr).toString('base64');
}

/**
 * Downsample mono Float32 microphone samples to 16kHz little-endian Int16 PCM
 * for Gemini Live API bidirectional audio streaming.
 * @param {Float32Array} float32Samples
 * @param {number} inputSampleRate
 * @param {number} targetSampleRate
 * @returns {Int16Array}
 */
export function downsampleFloat32ToPcm16(float32Samples, inputSampleRate, targetSampleRate = 16000) {
  if (!float32Samples || float32Samples.length === 0) return new Int16Array(0);
  const inRate = Math.max(8000, Number(inputSampleRate) || 16000);
  const outRate = Math.max(8000, Number(targetSampleRate) || 16000);

  if (Math.abs(inRate - outRate) < 1) {
    const out = new Int16Array(float32Samples.length);
    for (let i = 0; i < float32Samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, float32Samples[i]));
      out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }
    return out;
  }

  const ratio = inRate / outRate;
  const outLength = Math.max(1, Math.round(float32Samples.length / ratio));
  const out = new Int16Array(outLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outLength) {
    const nextOffsetBuffer = Math.min(float32Samples.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += float32Samples[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return out;
}

/**
 * Convert little-endian 16-bit PCM bytes (from Gemini Live 24kHz audio output)
 * into a normalized Float32Array [-1, 1] for Web Audio playback.
 * @param {Uint8Array} pcmBytes
 * @returns {Float32Array}
 */
export function pcm16BytesToFloat32(pcmBytes) {
  const bytes = pcmBytes instanceof Uint8Array ? pcmBytes : new Uint8Array(pcmBytes || 0);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount === 0) return new Float32Array(0);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return out;
}

/**
 * Wrap raw little-endian 16-bit PCM bytes in a valid 44-byte RIFF/WAVE header.
 * @param {Uint8Array} pcmBytes
 * @param {number} sampleRate
 * @param {number} numChannels
 * @returns {Uint8Array}
 */
export function pcm16BytesToWavBytes(pcmBytes, sampleRate = 24000, numChannels = 1) {
  const payload = pcmBytes instanceof Uint8Array ? pcmBytes : new Uint8Array(pcmBytes || 0);
  const channels = Math.max(1, Math.min(2, Number(numChannels) || 1));
  const rate = Math.max(8000, Number(sampleRate) || 24000);
  const bitsPerSample = 16;
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = rate * blockAlign;
  const dataSize = payload.byteLength;

  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);
  const writeAscii = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM audio format
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  const out = new Uint8Array(wavBuffer);
  out.set(payload, 44);
  return out;
}

/**
 * Score browser fallback voice quality so Google/Natural neural voices
 * always beat legacy robotic Windows SAPI voices (David/Mark/Zira).
 * @param {SpeechSynthesisVoice} voice
 * @returns {number}
 */
function scoreVoiceQuality(voice) {
  const name = String(voice?.name || '').toLowerCase();
  let score = 0;
  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 10;
  if (name.includes('google')) score += 7;
  if (LEGACY_ROBOTIC_VOICE_PATTERN.test(name) && !name.includes('natural') && !name.includes('online')) {
    score -= 3;
  }
  if (voice?.default) score += 1;
  return score;
}

/**
 * Choose the best matching SpeechSynthesisVoice with deterministic fallbacks.
 * @param {SpeechSynthesisVoice[]} voices
 * @param {string} targetLang
 * @returns {SpeechSynthesisVoice | null}
 */
export function selectBestSpeechVoice(voices, targetLang = 'en-US') {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const normalizedTarget = String(targetLang || 'en-US').toLowerCase().replace('_', '-');
  const langPrefix = normalizedTarget.split('-')[0];

  const pickBest = (candidates) => {
    if (!candidates.length) return null;
    return [...candidates].sort((a, b) => scoreVoiceQuality(b) - scoreVoiceQuality(a))[0];
  };

  const exact = voices.filter(
    (v) => String(v?.lang || '').toLowerCase().replace('_', '-') === normalizedTarget
  );
  if (exact.length > 0) return pickBest(exact);

  const prefix = voices.filter(
    (v) => String(v?.lang || '').toLowerCase().replace('_', '-').startsWith(`${langPrefix}-`) ||
           String(v?.lang || '').toLowerCase() === langPrefix
  );
  if (prefix.length > 0) return pickBest(prefix);

  const enUs = voices.filter(
    (v) => String(v?.lang || '').toLowerCase().replace('_', '-') === 'en-us'
  );
  if (enUs.length > 0) return pickBest(enUs);

  const anyEn = voices.filter(
    (v) => String(v?.lang || '').toLowerCase().startsWith('en')
  );
  if (anyEn.length > 0) return pickBest(anyEn);

  return voices.find((v) => v?.default) || voices[0] || null;
}

export const ASSISTANT_SPEECH_SPEEDS = [
  { value: 0.8, label: '0.8x (Slow & Clear)' },
  { value: 0.9, label: '0.9x (Clear)' },
  { value: 1.0, label: '1.0x (Normal)' }
];

export const DEFAULT_SPEECH_SPEED = 0.85;

export function normalizeSpeechSpeed(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_SPEECH_SPEED;
  if (n <= 0.82) return 0.8;
  if (n <= 0.94) return 0.9;
  return 1.0;
}

/**
 * Calm pacing instruction for Gemini Live Native Audio (preserves natural pitch).
 */
export function buildSpeechPacingInstruction(speed = DEFAULT_SPEECH_SPEED) {
  const s = Number(speed);
  if (s <= 0.82) {
    return 'SPEAKING PACE (MANDATORY): Speak SLOWLY and clearly at a calm, unhurried pace (~115–125 words per minute). Pause noticeably after every number, dollar figure, percentage, month, and sentence so every user can follow effortlessly.';
  }
  if (s <= 0.94) {
    return 'SPEAKING PACE (MANDATORY): Speak at a slightly slower, measured, crystal-clear pace (~130–140 words per minute). Add brief pauses after numbers, dollar amounts, percentages, and key takeaways.';
  }
  return 'SPEAKING PACE: Speak clearly at a natural conversational pace (~150 words per minute), pausing briefly after numbers and key takeaways.';
}
