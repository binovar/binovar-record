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
// Silero voice detection (0.9 MB): skips silence, so the model doesn't "invent" text there.
const VAD = { file: 'ggml-silero-v6.2.0.bin', url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin' };
const MODELS = {
  light: { file: 'ggml-small-q5_1.bin', mb: 190 },
  best: { file: 'ggml-large-v3-turbo-q5_0.bin', mb: 574 },
};

/* Phrases Whisper is known to "hear" in silence or music (they come from subtitle credits
   in its training data). A segment that is only one of these is dropped. */
const PHANTOMS = [
  /^legenda(s|do)? (por|pela|de)\b/i, /amara\.org/i, /^legendas? pela comunidade/i, /^transcri[çc][ãa]o (por|de)\b/i,
  /^obrigad[oa] por (assistir|ver)/i, /^inscreva-se/i, /^tchau[,.!]?\s*tchau/i,
  /^subtitles? by\b/i, /^(thanks|thank you) for watching/i, /^please subscribe/i, /^captions? by\b/i,
  /^תודה שצפיתם/, /^כתוביות(:| על ידי| ע"י)/, /^תרגום(:| על ידי| ע"י)/,
  /^sous-titr/i, /^untertitel/i, /^subt[ií]tulos? (por|realizados)/i,
];
function isPhantom(text) {
  const t = String(text || '').trim();
  if (!t) return true;
  if (/^\[[^\]]*\]$/.test(t) || /^\([^)]*\)$/.test(t) || /^[♪♫\s.…-]+$/.test(t)) return true;
  return PHANTOMS.some((re) => re.test(t));
}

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

async function ensureVad() {
  const dest = path.join(modelsDir(), VAD.file);
  if (fs.existsSync(dest)) return dest;
  try {
    const res = await fetch(process.env.WHISPER_VAD_URL || VAD.url);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100000) return null;
    fs.writeFileSync(dest + '.part', buf);
    fs.renameSync(dest + '.part', dest);
    return dest;
  } catch { return null; } // offline: transcribe without voice detection
}

/**
 * Transcribes 16 kHz mono WAV pieces in one run (the model loads once; each piece
 * detects its own language). onProgress(0..1).
 * Returns one { segments:[{start,end,text}] (seconds), language } per piece.
 */
async function transcribe(wavFiles, opts) {
  const vad = await ensureVad();
  return run(wavFiles, { ...opts, vad });
}
function run(wavFiles, { language, model, onProgress, vad }) {
  const bin = binaryPath();
  if (!bin) return Promise.reject(new Error('Local transcription is not available in this build'));
  const tag = path.join(os.tmpdir(), 'binovar-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7));
  const outs = wavFiles.map((f, i) => `${tag}-${i}`);
  const threads = Math.max(1, Math.min(8, (os.availableParallelism ? os.availableParallelism() : os.cpus().length) - 1));
  const args = ['-m', modelPath(model), '-l', language || 'auto', '-t', String(threads), '-oj', '-np', '-pp'];
  if (vad) args.push('--vad', '-vm', vad);
  wavFiles.forEach((f, i) => args.push('-f', f, '-of', outs[i]));
  let doneFiles = 0, lastP = 0;
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true });
    let err = '';
    const onData = (d) => {
      const s = d.toString();
      err += s;
      if (err.length > 20000) err = err.slice(-10000);
      for (const m of s.match(/progress\s*=\s*(\d+)%/g) || []) {
        const p = parseInt(m.replace(/\D/g, ''), 10) / 100;
        if (p < lastP) doneFiles++; // next piece started
        lastP = p;
        if (onProgress) onProgress(Math.min(1, (doneFiles + p) / wavFiles.length));
      }
    };
    p.stderr.on('data', onData);
    p.stdout.on('data', onData);
    p.on('error', reject);
    p.on('close', (code) => {
      try {
        if (code !== 0) throw new Error('whisper exited with code ' + code + ': ' + err.trim().split('\n').slice(-2).join(' '));
        resolve(outs.map((o) => {
          const j = JSON.parse(fs.readFileSync(o + '.json', 'utf8'));
          const segments = (j.transcription || [])
            .map((x) => ({ start: x.offsets.from / 1000, end: x.offsets.to / 1000, text: String(x.text || '').trim() }))
            .filter((x) => !isPhantom(x.text));
          return { segments, language: (j.result && j.result.language) || null };
        }));
      } catch (e) {
        reject(e);
      } finally {
        outs.forEach((o) => fs.rm(o + '.json', { force: true }, () => {}));
      }
    });
  });
}

module.exports = { isPhantom, MODELS, status, ensureModel, transcribe, hasModel, binaryPath };
