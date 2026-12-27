/*
 * OpenAI calls (transcription). Runs in the main process so the
 * API key never reaches the page. Uses only the built-in fetch/FormData.
 */
const fs = require('fs');
const path = require('path');

// OPENAI_BASE_URL lets you point to any OpenAI-compatible API (or a local mock for tests).
const BASE = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const MIME = { webm: 'audio/webm', m4a: 'audio/mp4', ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav' };

async function call(url, key, init, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    let res;
    try {
      res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${key}`, ...(init.headers || {}) }, signal: AbortSignal.timeout(180000) });
    } catch (err) {
      lastErr = err; await wait(1500 * (i + 1)); continue;
    }
    if (res.ok) return res.json();
    let msg = `HTTP ${res.status}`;
    try { const j = await res.json(); if (j.error && j.error.message) msg = j.error.message; } catch { /* not json */ }
    lastErr = new Error(msg);
    lastErr.status = res.status;
    if (res.status === 429 || res.status >= 500) { await wait(2000 * (i + 1)); continue; }
    throw lastErr;
  }
  throw lastErr;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function testKey(key) {
  if (!key) return { ok: false, error: 'empty' };
  try {
    await call(`${BASE}/models/whisper-1`, key, { method: 'GET' }, 1);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message, status: err.status || 0 };
  }
}

/** Transcribes one audio file (each part is ~3 min, far under the 25 MB limit). */
async function transcribe(key, file, { language, model }) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const buf = await fs.promises.readFile(file);
  model = model || 'whisper-1';
  const verbose = model === 'whisper-1';
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: MIME[ext] || 'audio/webm' }), path.basename(file));
  fd.append('model', model);
  fd.append('response_format', verbose ? 'verbose_json' : 'json');
  if (verbose) fd.append('timestamp_granularities[]', 'segment');
  if (language) fd.append('language', language);
  const r = await call(`${BASE}/audio/transcriptions`, key, { method: 'POST', body: fd });
  const text = (r.text || '').trim();
  const { isPhantom } = require('./local');
  let segments = r.segments ? r.segments.filter((sg) => !isPhantom(sg.text) && !(sg.no_speech_prob > 0.6 && sg.avg_logprob < -1)) : null;
  if (!segments) segments = text ? [{ start: 0, end: r.duration || 0, text }] : [];
  return { text, segments, language: normLang(r.language) };
}

const LANG_NAMES = { english: 'en', portuguese: 'pt', hebrew: 'he', spanish: 'es', french: 'fr', german: 'de', italian: 'it', russian: 'ru', arabic: 'ar' };
function normLang(l) {
  if (!l) return null;
  l = String(l).toLowerCase();
  return LANG_NAMES[l] || l.slice(0, 2);
}

module.exports = { testKey, transcribe };
