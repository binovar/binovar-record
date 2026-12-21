/**
 * Binovar Recorder — receiver for your own server (VPS), Node.js version.
 * Free for personal use (PolyForm Noncommercial 1.0.0, see LICENSE.md). Made by binovar.ai — https://binovar.ai
 *
 * No dependencies. Node 18+.
 *
 *   BINOVAR_RECORDER_TOKEN=your-long-random-token PORT=8790 node server.js
 *
 * Put it behind your HTTPS reverse proxy (nginx, Caddy…) and use
 * https://your-server.com/recorder/upload as the Upload URL in the app.
 * Recordings are saved in ./recordings/<id>/ (or STORAGE_DIR).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TOKEN = process.env.BINOVAR_RECORDER_TOKEN || '';
const PORT = +process.env.PORT || 8790;
const STORAGE = path.resolve(process.env.STORAGE_DIR || path.join(__dirname, 'recordings'));
const MAX_BYTES = (+process.env.MAX_MB || 2048) * 1024 * 1024;
const ALLOWED = new Set(['webm', 'm4a', 'ogg', 'mp4', 'json', 'txt']);

if (!TOKEN) { console.error('Set BINOVAR_RECORDER_TOKEN first.'); process.exit(1); }

const send = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
};
const sameToken = (given) => {
  const a = Buffer.from(String(given)), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

http.createServer(async (req, res) => {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!m || !sameToken(m[1].trim())) return send(res, 401, { ok: false, error: 'Invalid token' });

  if (req.method === 'GET') return send(res, 200, { ok: true, app: 'binovar-recorder' }); // "Test connection"
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
  if (+req.headers['content-length'] > MAX_BYTES) return send(res, 413, { ok: false, error: 'Too large' });

  try {
    // The built-in Web Request parses multipart/form-data for us.
    const form = await new Request('http://local/', { method: 'POST', headers: req.headers, body: req, duplex: 'half' }).formData();
    const id = String(form.get('id') || '').replace(/[^\w-]/g, '');
    if (!id) return send(res, 400, { ok: false, error: 'Missing id' });
    const dir = path.join(STORAGE, id);
    await fs.promises.mkdir(dir, { recursive: true });

    const saved = [];
    for (const [field, value] of form.entries()) {
      if (!['meta', 'transcript', 'screen', 'audio[]'].includes(field) || typeof value === 'string') continue;
      const name = path.basename(value.name || '');
      const ext = path.extname(name).slice(1).toLowerCase();
      if (!ALLOWED.has(ext) || !/^[\w.-]+$/.test(name)) continue;
      await fs.promises.writeFile(path.join(dir, name), Buffer.from(await value.arrayBuffer()));
      saved.push(name);
    }
    send(res, 200, { ok: true, id, files: saved });
  } catch (err) {
    send(res, 400, { ok: false, error: String(err.message || err) });
  }
}).listen(PORT, () => console.log(`Binovar Recorder receiver on :${PORT} → ${STORAGE}`));
