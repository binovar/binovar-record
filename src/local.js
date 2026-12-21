/*
 * Free local transcription with whisper.cpp (https://github.com/ggml-org/whisper.cpp).
 * Runs on this computer: no key, no cost, the audio never leaves the machine.
 *
 * • The whisper-cli program ships inside the installer (resources/bin).
 * • The model is downloaded once, the first time it is needed.
 * • whisper-cli reads WAV, so each part is converted to 16 kHz mono WAV first
 *   (the page does it with Web Audio, see convertToWav in main.js).
 */
const { app } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MODEL_BASE = process.env.WHISPER_MODEL_BASE_URL || 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';
const MODELS = {
  light: { file: 'ggml-small-q5_1.bin', mb: 190 },
  best: { file: 'ggml-large-v3-turbo-q5_0.bin', mb: 574 },
};

const exeName = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';

function binaryPath() {
  const candidates = [
    path.join(process.resourcesPath || '', 'bin', exeName),                                  // installed app
    path.join(__dirname, '..', 'bin', process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux', exeName), // dev
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

const modelsDir = () => { const d = path.join(app.getPath('userData'), 'models'); fs.mkdirSync(d, { recursive: true }); return d; };
const modelPath = (key) => path.join(modelsDir(), (MODELS[key] || MODELS.light).file);
const hasModel = (key) => fs.existsSync(modelPath(key));

function status() {
  return {
    available: !!binaryPath(),
    models: Object.fromEntries(Object.entries(MODELS).map(([k, v]) => [k, { mb: v.mb, ready: hasModel(k) }])),
  };
}

const downloads = new Map(); // key -> promise

/** Downloads the model once. onProgress(0..1). Safe to call many times. */
function ensureModel(key, onProgress) {
  if (!MODELS[key]) key = 'light';
  if (hasModel(key)) return Promise.resolve(modelPath(key));
  if (downloads.has(key)) { const d = downloads.get(key); if (onProgress) d.listeners.add(onProgress); return d.promise; }
  const listeners = new Set(onProgress ? [onProgress] : []);
  const promise = (async () => {
    const dest = modelPath(key);
    const tmp = dest + '.part';
    const res = await fetch(`${MODEL_BASE}/${MODELS[key].file}`);
    if (!res.ok || !res.body) throw new Error(`Model download failed (HTTP ${res.status})`);
    const total = +res.headers.get('content-length') || MODELS[key].mb * 1024 * 1024;
    const out = fs.createWriteStream(tmp);
    let got = 0, last = 0;
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const p = got / total;
      if (p - last > 0.005) { last = p; listeners.forEach((f) => f(Math.min(p, 1))); }
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    if (got < total * 0.98) throw new Error('Model download was interrupted');
    fs.renameSync(tmp, dest);
    listeners.forEach((f) => f(1));
    return dest;
  })().finally(() => downloads.delete(key));
  downloads.set(key, { promise, listeners });
  return promise;
}

/** Transcribes a 16 kHz mono WAV. onProgress(0..1). Returns { text, segments:[{start,end,text}] (seconds), language }. */
function transcribe(wavFile, { language, model, onProgress }) {
  const bin = binaryPath();
  if (!bin) return Promise.reject(new Error('Local transcription is not available in this build'));
  const outBase = path.join(os.tmpdir(), 'binovar-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7));
  const threads = Math.max(1, Math.min(8, (os.availableParallelism ? os.availableParallelism() : os.cpus().length) - 1));
  const args = ['-m', modelPath(model), '-f', wavFile, '-l', language || 'auto', '-t', String(threads), '-oj', '-of', outBase, '-np', '-pp'];
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true });
    let err = '';
    const onData = (d) => {
      const s = d.toString();
      err += s;
      if (err.length > 20000) err = err.slice(-10000);
      const m = s.match(/progress\s*=\s*(\d+)%/g);
      if (m && onProgress) onProgress(Math.min(1, parseInt(m[m.length - 1].replace(/\D/g, ''), 10) / 100));
    };
    p.stderr.on('data', onData);
    p.stdout.on('data', onData);
    p.on('error', reject);
    p.on('close', (code) => {
      const jf = outBase + '.json';
      try {
        if (code !== 0) throw new Error('whisper exited with code ' + code + ': ' + err.trim().split('\n').slice(-2).join(' '));
        const j = JSON.parse(fs.readFileSync(jf, 'utf8'));
        const segments = (j.transcription || [])
          .map((s) => ({ start: s.offsets.from / 1000, end: s.offsets.to / 1000, text: String(s.text || '').trim() }))
          .filter((s) => s.text && !/^\[(BLANK_AUDIO|MUSIC|Music|NO_SPEECH)\]$/i.test(s.text) && !/^\(.*\)$/.test(s.text));
        resolve({ text: segments.map((s) => s.text).join(' '), segments, language: (j.result && j.result.language) || null });
      } catch (e) {
        reject(e);
      } finally {
        fs.rm(jf, { force: true }, () => {});
      }
    });
  });
}

module.exports = { MODELS, status, ensureModel, transcribe, hasModel, binaryPath };
