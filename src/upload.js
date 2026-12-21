/*
 * Optional upload to the user's own server (VPS). The repository ships
 * server/upload.php, which accepts exactly this request.
 *
 *   POST <url>   Authorization: Bearer <token>   multipart/form-data
 *     id, title, created_at, duration_ms, language
 *     meta           recording.json (transcript, summary, next steps…)
 *     transcript     transcript.txt
 *     audio[]        the audio parts, in order
 *     screen         screen.webm (only if the screen was recorded)
 */
const fs = require('fs');
const path = require('path');

function checkUrl(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error('Invalid URL'); }
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('Use an https:// address');
  return u.href;
}

async function test(url, token) {
  try {
    const res = await fetch(checkUrl(url), { method: 'GET', headers: { Authorization: `Bearer ${token || ''}` }, signal: AbortSignal.timeout(15000) });
    const j = await res.json().catch(() => null);
    if (res.ok && j && j.ok) return { ok: true };
    return { ok: false, error: (j && j.error) || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function transcriptText(m) {
  const t = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  return (m.segments || []).map((s) => `[${t(s.start)}] ${s.text}`).join('\n');
}

async function upload(url, token, dir, m) {
  const fd = new FormData();
  fd.append('id', m.id);
  fd.append('title', m.title || '');
  fd.append('created_at', new Date(m.createdAt).toISOString());
  fd.append('duration_ms', String(m.durationMs || 0));
  fd.append('language', m.language || '');
  fd.append('meta', new Blob([JSON.stringify(m, null, 2)], { type: 'application/json' }), 'recording.json');
  fd.append('transcript', new Blob([transcriptText(m)], { type: 'text/plain' }), 'transcript.txt');
  for (const p of m.parts || []) {
    const f = path.join(dir, p.file);
    if (fs.existsSync(f)) fd.append('audio[]', await fs.openAsBlob(f, { type: 'audio/webm' }), p.file);
  }
  if (m.screenFile && fs.existsSync(path.join(dir, m.screenFile))) {
    fd.append('screen', await fs.openAsBlob(path.join(dir, m.screenFile), { type: 'video/webm' }), m.screenFile);
  }
  const res = await fetch(checkUrl(url), { method: 'POST', headers: { Authorization: `Bearer ${token || ''}` }, body: fd });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j || !j.ok) throw new Error((j && j.error) || `HTTP ${res.status}`);
  return j;
}

module.exports = { test, upload, transcriptText };
