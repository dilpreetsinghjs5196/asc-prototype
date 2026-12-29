import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ASSISTANT_HUMAN_VOICES,
  sanitizeTextForSpeech,
  chunkTextForSpeech,
  selectBestSpeechVoice,
  parseSampleRateFromMimeType,
  pcm16BytesToWavBytes,
  downsampleFloat32ToPcm16,
  pcm16BytesToFloat32,
  uint8ArrayToBase64,
  base64ToUint8Array
} from '../src/utils/assistantSpeech.js';

describe('Assistant SHA speech helpers', () => {
  it('sanitizeTextForSpeech strips markdown while preserving words and pauses', () => {
    const raw = '## December Summary\n- **Total Cases:** 33\n- See [Report](https://example.com/r) for `OR 1` details.';
    const cleaned = sanitizeTextForSpeech(raw);
    assert.ok(!cleaned.includes('##'));
    assert.ok(!cleaned.includes('**'));
    assert.ok(!cleaned.includes('https://example.com'));
    assert.ok(!cleaned.includes('`'));
    assert.match(cleaned, /December Summary\./);
    assert.match(cleaned, /Total Cases: 33/);
    assert.match(cleaned, /See Report for OR 1 details\./);
  });

  it('chunkTextForSpeech splits long multi-sentence text without losing words', () => {
    const longText = [
      'Operating room utilization in December 2026 was 29.4 percent across 31 active room days.',
      'Dr. Basile Andrea completed 12 cases with an average turnover time of 28 minutes.',
      'Net margin per operating room hour reached 951 dollars, below the 1,250 dollar target.',
      'Recommended action is to release unused Tuesday morning block capacity before the 72-hour cutoff.'
    ].join(' ');

    const chunks = chunkTextForSpeech(longText, 140);
    assert.ok(chunks.length >= 3, `Expected >= 3 chunks, got ${chunks.length}`);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 140, `Chunk exceeded maxChars: ${chunk.length}`);
    }
    assert.equal(chunks.join(' '), sanitizeTextForSpeech(longText));
  });

  it('chunkTextForSpeech handles a single very long clause safely', () => {
    const singleLong = Array.from({ length: 45 }, (_, i) => `metric${i}`).join(' ');
    const chunks = chunkTextForSpeech(singleLong, 80);
    assert.ok(chunks.length > 1);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 80);
    }
    assert.equal(chunks.join(' '), singleLong);
  });

  it('selectBestSpeechVoice ranks Natural/Google voices above legacy Microsoft David', () => {
    const voices = [
      { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true },
      { name: 'Google US English', lang: 'en-US', localService: false, default: false },
      { name: 'Microsoft Sabina', lang: 'es-MX', localService: true, default: false },
      { name: 'Google français', lang: 'fr-FR', localService: false, default: false }
    ];

    assert.equal(selectBestSpeechVoice(voices, 'en-US')?.name, 'Google US English');

    const withNatural = [
      ...voices,
      { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', localService: false, default: false }
    ];
    assert.equal(
      selectBestSpeechVoice(withNatural, 'en-US')?.name,
      'Microsoft Aria Online (Natural) - English (United States)'
    );
    assert.equal(selectBestSpeechVoice(voices, 'es-US')?.lang, 'es-MX');
    assert.equal(selectBestSpeechVoice(voices, 'fr-FR')?.lang, 'fr-FR');
    assert.equal(selectBestSpeechVoice(voices, 'de-DE')?.lang, 'en-US');
    assert.equal(selectBestSpeechVoice([], 'en-US'), null);
  });

  it('pcm16BytesToWavBytes wraps PCM16 data in a valid 44-byte RIFF/WAVE header', () => {
    const pcm = new Uint8Array([0, 0, 10, 0, 20, 0, 30, 0]);
    const wav = pcm16BytesToWavBytes(pcm, 24000, 1);
    const ascii = (start, len) => String.fromCharCode(...wav.slice(start, start + len));
    const view = new DataView(wav.buffer);

    assert.equal(wav.byteLength, 44 + pcm.byteLength);
    assert.equal(ascii(0, 4), 'RIFF');
    assert.equal(view.getUint32(4, true), 36 + pcm.byteLength);
    assert.equal(ascii(8, 4), 'WAVE');
    assert.equal(ascii(12, 4), 'fmt ');
    assert.equal(view.getUint32(24, true), 24000);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(ascii(36, 4), 'data');
    assert.equal(view.getUint32(40, true), pcm.byteLength);
    assert.deepEqual([...wav.slice(44)], [...pcm]);
  });

  it('parseSampleRateFromMimeType extracts Hz rate and defaults to 24000', () => {
    assert.equal(parseSampleRateFromMimeType('audio/L16;codec=pcm;rate=24000'), 24000);
    assert.equal(parseSampleRateFromMimeType('audio/l16; rate=16000; channels=1'), 16000);
    assert.equal(parseSampleRateFromMimeType('audio/wav'), 24000);
  });

  it('ASSISTANT_HUMAN_VOICES exports Aoede default plus male & female choices', () => {
    assert.ok(ASSISTANT_HUMAN_VOICES.length >= 4);
    assert.equal(ASSISTANT_HUMAN_VOICES[0].id, 'Aoede');
    assert.ok(ASSISTANT_HUMAN_VOICES.some((v) => v.id === 'Charon'));
  });

  it('Chatbot.jsx Live Voice loop uses single-timer state machine and never restarts inside onerror', () => {
    const src = fs.readFileSync(new URL('../src/components/Chatbot.jsx', import.meta.url), 'utf8');
    assert.ok(src.includes('liveRestartTimerRef'), 'Expected liveRestartTimerRef single-timer guard');
    assert.ok(src.includes('clearLiveRestartTimer'), 'Expected clearLiveRestartTimer helper');
    assert.ok(src.includes('abortActiveLiveRecognition'), 'Expected abortActiveLiveRecognition helper');
    assert.ok(src.includes('liveBusyRef'), 'Expected liveBusyRef lock during thinking/speaking');
    const onErrorMatch = src.match(/recognition\.onerror\s*=\s*\([^)]*\)\s*=>\s*\{([\s\S]*?)\n\s*\};/);
    assert.ok(onErrorMatch, 'Expected recognition.onerror handler');
    const onErrorCodeOnly = onErrorMatch[1].replace(/\/\/.*$/gm, '');
    assert.ok(
      !onErrorCodeOnly.includes('startLiveListeningLoop') && !onErrorCodeOnly.includes('setTimeout'),
      'recognition.onerror must NEVER schedule startLiveListeningLoop (onend always follows onerror)'
    );
  });

  it('downsampleFloat32ToPcm16 downsamples 48kHz->16kHz, clamps, and round-trips with pcm16BytesToFloat32', () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) {
      input[i] = i % 2 === 0 ? 0.5 : -0.5;
    }
    input[0] = 2.0;   // clamp high
    input[1] = -2.0;  // clamp low

    const pcm = downsampleFloat32ToPcm16(input, 48000, 16000);
    assert.equal(pcm.length, 160);
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const floats = pcm16BytesToFloat32(bytes);
    assert.equal(floats.length, 160);
    for (const v of floats) {
      assert.ok(v >= -1.0 && v <= 1.0);
    }

    const roundTrip = base64ToUint8Array(uint8ArrayToBase64(bytes));
    assert.deepEqual([...roundTrip], [...bytes]);
  });

  it('gemini.js pins lastWorkingModelName and geminiLiveAudio.js enables echoCancellation + barge-in', () => {
    const geminiSrc = fs.readFileSync(new URL('../src/lib/gemini.js', import.meta.url), 'utf8');
    assert.ok(geminiSrc.includes('lastWorkingModelName'));
    assert.ok(!geminiSrc.includes('currentModelIndex'));
    assert.ok(geminiSrc.includes('gemini-3.1-flash-live-preview'));
    assert.ok(
      !geminiSrc.includes('Read the following response aloud'),
      'synthesizeHumanSpeech must send bare text only (TTS models read wrapper instructions aloud)'
    );

    const liveSrc = fs.readFileSync(new URL('../src/lib/geminiLiveAudio.js', import.meta.url), 'utf8');
    assert.ok(liveSrc.includes('START_OF_ACTIVITY_INTERRUPTS'));
    assert.ok(liveSrc.includes('echoCancellation: true'));
  });
});
