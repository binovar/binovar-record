/*
 * Binovar Recorder — main process.
 * Open source under the GNU AGPL v3 (see LICENSE). Copyright (c) 2026 Binovar — https://binovar.ai
 *
 * macOS: lives in the menu bar and opens right under its icon.
 * Windows: opens in the middle of the screen, with an icon in the tray.
 */
const {
  app, BrowserWindow, Tray, Menu, ipcMain, session, desktopCapturer, nativeImage,
  screen, shell, dialog, safeStorage, systemPreferences, Notification, clipboard,
} = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const api = require('./openai');
const uploader = require('./upload');
const local = require('./local');
const meetings = require('./meetings');

const IS_MAC = process.platform === 'darwin';
const WIN_W = 380;
const WIN_H = 720;

let win = null;
let tray = null;
let quitting = false;
let keepOpen = false; // macOS: don't hide on blur while a native dialog is open

// Only one copy of the app at a time.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => showWindow());

/* ───────────── settings & storage ───────────── */

const dataDir = () => path.join(app.getPath('userData'));
const settingsFile = () => path.join(dataDir(), 'settings.json');
const DEFAULT_SETTINGS = {
  uiLang: null,            // 'pt' | 'en' | 'he' — null = follow the system
  speechLang: 'auto',      // 'auto' | 'pt' | 'en' | 'he' | ...
  summary: true,
  sources: { mic: true, system: true, screen: false },
  vpsUrl: '',
  vpsAutoUpload: false,
  detectMeetings: true,    // offer to record when Zoom/Teams/Meet… start using the microphone
  engine: null,            // 'local' | 'openai' — null = OpenAI if there is a key, else local
  localModel: 'light',     // 'light' | 'best'
  transcribeModel: 'whisper-1',
  summaryModel: 'gpt-4o-mini',
  recordingsDir: null,     // null = Documents/Binovar Recorder
  apiKeyEnc: null,         // encrypted with the OS keychain (safeStorage)
  vpsTokenEnc: null,
};

function readSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}
function writeSettings(s) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}
function encrypt(text) {
  if (!text) return null;
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64');
  return 'raw:' + Buffer.from(text).toString('base64');
}
function decrypt(v) {
  if (!v) return '';
  try {
    if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
    if (v.startsWith('raw:')) return Buffer.from(v.slice(4), 'base64').toString();
  } catch { /* key from another machine/user */ }
  return '';
}
const apiKey = () => decrypt(readSettings().apiKeyEnc);
const vpsToken = () => decrypt(readSettings().vpsTokenEnc);
function engineOf(s) {
  if (s.engine === 'local' || s.engine === 'openai') return s.engine;
  return decrypt(s.apiKeyEnc) ? 'openai' : 'local';
}

function recordingsDir() {
  const s = readSettings();
  const dir = s.recordingsDir || path.join(app.getPath('documents'), 'Binovar Recorder');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const recDir = (id) => path.join(recordingsDir(), String(id).replace(/[^\w-]/g, ''));
const metaFile = (id) => path.join(recDir(id), 'recording.json');

async function readMeta(id) {
  return JSON.parse(await fsp.readFile(metaFile(id), 'utf8'));
}
// Every change to a recording.json goes through one queue per recording, so two
// updates (e.g. a part finishing while you press stop) never overwrite each other.
const locks = new Map();
function withLock(id, fn) {
  const prev = locks.get(id) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  locks.set(id, run.finally(() => { if (locks.get(id) === run) locks.delete(id); }));
  return run;
}
let tmpSeq = 0;
async function rawWrite(meta) {
  await fsp.mkdir(recDir(meta.id), { recursive: true });
  const tmp = `${metaFile(meta.id)}.${process.pid}.${++tmpSeq}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(meta, null, 2));
  for (let i = 0; ; i++) {
    try { await fsp.rename(tmp, metaFile(meta.id)); break; } catch (err) {
      // Windows: antivirus/indexer can hold the file for a moment.
      if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) { await fsp.rm(tmp, { force: true }).catch(() => {}); throw err; }
      await new Promise((r) => setTimeout(r, 60 * (i + 1)));
    }
  }
  send('recording:changed', meta);
  return meta;
}
const writeMeta = (meta) => withLock(meta.id, () => rawWrite(meta));
function updateMeta(id, fn) {
  return withLock(id, async () => {
    const m = await readMeta(id);
    const out = (await fn(m)) || m;
    return rawWrite(out);
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/* ───────────── window & tray ───────────── */

function createWindow() {
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    skipTaskbar: IS_MAC,
    alwaysOnTop: false,
    title: 'Binovar Recorder',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false, // keep recording while hidden
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
  if (IS_MAC) {
    win.on('blur', () => {
      if (keepOpen || win.webContents.isDevToolsOpened() || Date.now() - shownAt < 800) return;
      win.hide();
    });
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
}

function positionUnderTray() {
  if (!tray || !win) return;
  const b = tray.getBounds();
  const display = b.width ? screen.getDisplayNearestPoint({ x: b.x, y: b.y }) : screen.getPrimaryDisplay();
  const wa = display.workArea;
  // If the icon is hidden (e.g. behind the notch), open at the top right.
  let x = b.width ? Math.round(b.x + b.width / 2 - WIN_W / 2) : wa.x + wa.width - WIN_W - 12;
  x = Math.max(wa.x + 8, Math.min(x, wa.x + wa.width - WIN_W - 8));
  const y = Math.round(wa.y + 6);
  win.setPosition(x, y, false);
}

let shownAt = 0;
function showWindow() {
  if (!win) return;
  if (IS_MAC) positionUnderTray(); else if (!win.isVisible()) win.center();
  if (win.isMinimized()) win.restore();
  shownAt = Date.now();
  // A menu bar app is not active by itself: bring it forward, or the window
  // would lose focus (and hide) right after it appears.
  if (IS_MAC) app.focus({ steal: true });
  win.show();
  win.focus();
}
function toggleWindow() {
  if (win.isVisible() && (IS_MAC || win.isFocused())) win.hide(); else showWindow();
}

function trayImage(recording) {
  const name = IS_MAC ? (recording ? 'trayRecTemplate.png' : 'trayTemplate.png') : (recording ? 'tray-rec.png' : 'tray.png');
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'build', name));
  if (IS_MAC) img.setTemplateImage(true);
  return img;
}

function createTray() {
  tray = new Tray(trayImage(false));
  tray.setToolTip('Binovar Recorder');
  tray.on('click', toggleWindow);
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate([
    { label: 'Binovar Recorder', click: showWindow },
    { label: 'binovar.ai', click: () => shell.openExternal('https://binovar.ai') },
    { label: 'Binovar Recorder Web · record.binovar.ai', click: () => shell.openExternal('https://record.binovar.ai/?utm_source=desktop&utm_medium=tray&utm_campaign=open_core') },
    { type: 'separator' },
    { label: IS_MAC ? 'Quit' : 'Exit', click: () => { quitting = true; app.quit(); } },
  ])));
}

/* ───────────── screen / system audio capture ───────────── */

function setupCapture() {
  // getDisplayMedia() in the page asks here. We grant the main screen and
  // the computer audio ("loopback": Windows natively, macOS 14.2+ via CoreAudio).
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      const primary = screen.getPrimaryDisplay().id;
      const src = sources.find((s) => String(s.display_id) === String(primary)) || sources[0];
      if (!src) return callback(null);
      callback({ video: src, audio: request.audioRequested ? 'loopback' : undefined });
    }).catch(() => callback(null));
  });
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['media', 'display-capture', 'notifications', 'clipboard-sanitized-write'].includes(permission));
  });
}

/* ───────────── IPC ───────────── */

/* Is this computer good for local transcription? A first guess from the hardware,
   then the real speed measured on each local transcription (seconds of work per second of audio). */
function hardware() {
  const osm = require('os');
  const cores = osm.availableParallelism ? osm.availableParallelism() : osm.cpus().length;
  const ramGB = Math.round(osm.totalmem() / 1024 ** 3);
  const appleSilicon = IS_MAC && (process.arch === 'arm64' || app.runningUnderARM64Translation);
  let verdict = appleSilicon || (cores >= 8 && ramGB >= 16) ? 'good' : cores >= 4 && ramGB >= 8 ? 'ok' : 'weak';
  const rtf = readSettings().localSpeed; // measured
  if (typeof rtf === 'number') verdict = rtf > 1 ? 'weak' : rtf > 0.45 ? 'ok' : 'good';
  return { cores, ramGB, appleSilicon, cpu: (osm.cpus()[0] || {}).model || '', rtf: rtf ?? null, verdict };
}

function publicSettings() {
  const s = readSettings();
  const k = apiKey();
  return {
    ...s,
    apiKeyEnc: undefined, vpsTokenEnc: undefined,
    hasApiKey: !!k,
    apiKeyHint: k ? k.slice(0, 7) + '••••••••' + k.slice(-4) : '',
    hasVpsToken: !!vpsToken(),
    engineResolved: engineOf(s),
    local: local.status(),
    hardware: hardware(),
    recordingsDirResolved: recordingsDir(),
    systemLang: app.getLocale(),
    platform: process.platform,
    version: app.getVersion(),
  };
}

ipcMain.handle('settings:get', () => publicSettings());
ipcMain.handle('settings:set', (e, patch) => {
  const s = readSettings();
  const next = { ...s };
  for (const k of ['uiLang', 'speechLang', 'summary', 'sources', 'vpsUrl', 'vpsAutoUpload', 'transcribeModel', 'summaryModel', 'engine', 'localModel', 'detectMeetings']) {
    if (k in patch) next[k] = patch[k];
  }
  if ('apiKey' in patch) next.apiKeyEnc = encrypt(String(patch.apiKey || '').trim());
  if ('vpsToken' in patch) next.vpsTokenEnc = encrypt(String(patch.vpsToken || '').trim());
  writeSettings(next);
  return publicSettings();
});
ipcMain.handle('settings:testKey', async (e, key) => api.testKey(String(key || apiKey()).trim()));
ipcMain.handle('settings:pickDir', async () => {
  keepOpen = true;
  try {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return publicSettings();
    const s = readSettings(); s.recordingsDir = r.filePaths[0]; writeSettings(s);
    return publicSettings();
  } finally { keepOpen = false; }
});

ipcMain.handle('perm:prepare', async (e, sources) => {
  // macOS asks once for the microphone; screen/system-audio prompts come from the OS on first use.
  if (IS_MAC && sources.mic) {
    const st = systemPreferences.getMediaAccessStatus('microphone');
    if (st !== 'granted') {
      const ok = await systemPreferences.askForMediaAccess('microphone');
      if (!ok) return { ok: false, reason: 'mic' };
    }
  }
  if (IS_MAC && (sources.system || sources.screen)) {
    const st = systemPreferences.getMediaAccessStatus('screen');
    if (st === 'denied') return { ok: false, reason: 'screen' };
  }
  return { ok: true };
});
ipcMain.handle('perm:openSettings', (e, which) => {
  if (IS_MAC) {
    const pane = which === 'mic' ? 'Privacy_Microphone' : 'Privacy_ScreenCapture';
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + pane);
  } else {
    shell.openExternal(which === 'mic' ? 'ms-settings:privacy-microphone' : 'ms-settings:privacy');
  }
});

ipcMain.handle('rec:list', async () => {
  const dir = recordingsDir();
  const out = [];
  for (const name of await fsp.readdir(dir).catch(() => [])) {
    try { out.push(JSON.parse(await fsp.readFile(path.join(dir, name, 'recording.json'), 'utf8'))); } catch { /* not a recording */ }
  }
  out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return out;
});
ipcMain.handle('rec:get', (e, id) => readMeta(id));
ipcMain.handle('rec:create', async (e, info) => {
  const id = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6);
  const meta = {
    id,
    title: info.title || '',
    createdAt: Date.now(),
    status: 'recording',
    sources: info.sources,
    speechLang: info.speechLang || 'auto',
    mime: info.mime,
    parts: [],          // { idx, file, startMs, durationMs, status: 'saved'|'transcribing'|'done'|'error', error }
    durationMs: 0,
    screenFile: info.sources.screen ? 'screen.webm' : null,
    markers: [],
    segments: [],
    language: null,
    summary: null,
    nextSteps: null,
    upload: null,
  };
  await writeMeta(meta);
  setRecordingState(true);
  return meta;
});
ipcMain.handle('rec:savePart', async (e, id, part, bytes) => {
  const ext = (part.mime || '').includes('mp4') ? 'm4a' : (part.mime || '').includes('ogg') ? 'ogg' : 'webm';
  const file = `part-${String(part.idx).padStart(3, '0')}.${ext}`;
  await fsp.writeFile(path.join(recDir(id), file), Buffer.from(bytes));
  const meta = await updateMeta(id, (m) => {
    m.parts = m.parts.filter((p) => p.idx !== part.idx);
    m.parts.push({ idx: part.idx, file, startMs: part.startMs, durationMs: part.durationMs, status: 'saved' });
    m.parts.sort((a, b) => a.idx - b.idx);
    m.durationMs = Math.max(m.durationMs, part.startMs + part.durationMs);
  });
  queueTranscription(id);
  return meta;
});
// Screen video: chunks are appended to one file while recording.
ipcMain.handle('rec:appendScreen', async (e, id, bytes) => {
  await fsp.appendFile(path.join(recDir(id), 'screen.webm'), Buffer.from(bytes));
  return true;
});
ipcMain.handle('rec:finish', async (e, id, info) => {
  const meta = await updateMeta(id, (m) => {
    m.status = 'processing';
    m.markers = info.markers || [];
    m.durationMs = info.durationMs || m.durationMs;
  });
  setRecordingState(false);
  queueTranscription(id);
  return meta;
});
ipcMain.handle('rec:tick', (e, label) => {
  if (tray && IS_MAC) tray.setTitle(label ? ' ' + label : '');
  if (tray) tray.setToolTip(label ? 'Binovar Recorder · ' + label : 'Binovar Recorder');
});
ipcMain.handle('rec:rename', (e, id, title) => updateMeta(id, (m) => { m.title = String(title || '').slice(0, 140); }));
ipcMain.handle('rec:delete', async (e, id, labels = {}) => {
  keepOpen = true;
  try {
    const m = await readMeta(id);
    const r = await dialog.showMessageBox(win, {
      type: 'warning', buttons: [labels.yes || 'Delete', labels.no || 'Cancel'], defaultId: 1, cancelId: 1,
      message: (m.title || id),
      detail: labels.detail || 'This deletes the audio, the screen video and the transcript from this computer.',
    });
    if (r.response !== 0) return false;
    await fsp.rm(recDir(id), { recursive: true, force: true });
    return true;
  } finally { keepOpen = false; }
});
ipcMain.handle('rec:retry', async (e, id) => {
  await updateMeta(id, (m) => {
    m.parts.forEach((p) => { if (p.status === 'error') { p.status = 'saved'; p.error = null; } });
    if (m.status === 'error') { m.status = 'processing'; m.error = null; }
    if (m.summaryError) m.summaryError = null;
  });
  queueTranscription(id);
  return readMeta(id);
});
ipcMain.handle('rec:fileUrl', (e, id, file) => {
  const p = path.join(recDir(id), path.basename(file));
  return require('url').pathToFileURL(p).href;
});
ipcMain.handle('rec:openFolder', (e, id) => shell.openPath(id ? recDir(id) : recordingsDir()));
ipcMain.handle('rec:export', async (e, id, kind, content) => {
  keepOpen = true;
  try {
    const m = await readMeta(id);
    const safe = (m.title || 'recording').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'recording';
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('downloads'), `${safe}.${kind}`),
      filters: [{ name: kind.toUpperCase(), extensions: [kind] }],
    });
    if (r.canceled || !r.filePath) return false;
    await fsp.writeFile(r.filePath, content, 'utf8');
    shell.showItemInFolder(r.filePath);
    return true;
  } finally { keepOpen = false; }
});
ipcMain.handle('clipboard:write', (e, text) => { clipboard.writeText(String(text)); return true; });
ipcMain.handle('rec:upload', async (e, id) => runUpload(id));
ipcMain.handle('vps:test', async (e, url, token) => uploader.test(url || readSettings().vpsUrl, token || vpsToken()));

ipcMain.handle('local:download', async (e, key) => {
  try {
    await local.ensureModel(key, (p) => send('local:progress', { key, p }));
    return { ok: true, settings: publicSettings() };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

/* The page converts audio to 16 kHz mono WAV for whisper.cpp (Web Audio decodes webm/opus). */
const conversions = new Map();
let convSeq = 0;
function convertToWav(file) {
  return new Promise((resolve, reject) => {
    const id = ++convSeq;
    const timer = setTimeout(() => { conversions.delete(id); reject(new Error('Audio conversion timed out')); }, 120000);
    conversions.set(id, { resolve, reject, timer });
    fs.promises.readFile(file).then((buf) => {
      if (!win || win.isDestroyed()) throw new Error('Window closed');
      win.webContents.send('convert:wav', { id, bytes: buf });
    }).catch((err) => { clearTimeout(timer); conversions.delete(id); reject(err); });
  });
}
ipcMain.handle('convert:done', (e, id, bytes, error) => {
  const c = conversions.get(id);
  if (!c) return;
  conversions.delete(id); clearTimeout(c.timer);
  if (error || !bytes) c.reject(new Error(error || 'Conversion failed'));
  else c.resolve(bytes.map((ch) => ({ start: ch.start, buf: Buffer.from(ch.bytes) })));
});

ipcMain.handle('win:minimize', () => { if (IS_MAC) win.hide(); else win.minimize(); });
ipcMain.handle('win:close', () => win.hide());
ipcMain.handle('win:keepOpen', (e, v) => { keepOpen = !!v; });
ipcMain.handle('open:external', (e, url) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
});

let isRecording = false;
function setRecordingState(rec) {
  isRecording = rec;
  if (!rec) meetingApp = null;
  if (tray) tray.setImage(trayImage(rec));
  if (!rec && tray && IS_MAC) tray.setTitle('');
}

/* ───────────── transcription queue ───────────── */

const running = new Map(); // id -> promise

function queueTranscription(id) {
  if (running.has(id)) { running.get(id).again = true; return; }
  const job = { again: false };
  running.set(id, job);
  (async () => {
    try {
      do { job.again = false; await processRecording(id); } while (job.again);
    } catch (err) {
      console.error('process', id, err);
      // Never leave a recording stuck on "processing": show the error and a "Try again" button.
      await updateMeta(id, (x) => {
        if (x.status === 'processing') { x.status = 'error'; x.error = String(err.message || err); x.step = null; }
        x.parts.forEach((p) => { if (p.status === 'transcribing') { p.status = 'error'; p.error = String(err.message || err); } });
      }).catch(() => {});
    } finally {
      running.delete(id);
    }
  })();
}

async function processRecording(id) {
  const key = apiKey();
  const s = readSettings();
  const engine = engineOf(s);
  let m = await readMeta(id);
  if (engine === 'openai' && !key) {
    if (m.status === 'processing') await updateMeta(id, (x) => { x.status = 'needs-key'; });
    return;
  }
  if (engine === 'local' && m.parts.some((p) => p.status === 'saved')) {
    if (!local.binaryPath()) {
      await updateMeta(id, (x) => { x.parts.forEach((p) => { if (p.status === 'saved') { p.status = 'error'; p.error = 'Local transcription is not available in this build'; } }); });
    } else if (!local.hasModel(s.localModel)) {
      await updateMeta(id, (x) => { x.step = 'model'; });
      try {
        await local.ensureModel(s.localModel, (p) => send('proc:progress', { id, kind: 'model', p }));
      } catch (err) {
        await updateMeta(id, (x) => { x.step = null; x.parts.forEach((p) => { if (p.status === 'saved') { p.status = 'error'; p.error = String(err.message || err); } }); });
      }
      await updateMeta(id, (x) => { if (x.step === 'model') x.step = null; });
    }
  }
  // 1) transcribe each part, in order, 2 at a time
  const todo = m.parts.filter((p) => p.status === 'saved');
  m = await readMeta(id);
  todo.splice(0, todo.length, ...m.parts.filter((p) => p.status === 'saved'));
  const lang = m.speechLang && m.speechLang !== 'auto' ? m.speechLang : null;
  // Each part is cut into ~30 s WAV pieces; every piece detects its own language,
  // so conversations that switch language are transcribed correctly.
  const runOne = async (p) => {
    const file = path.join(recDir(id), p.file);
    const chunks = await convertToWav(file);
    const base = path.join(require('os').tmpdir(), `binovar-${id}-${p.idx}`);
    const files = chunks.map((c, i) => `${base}-${i}.wav`);
    await Promise.all(chunks.map((c, i) => fsp.writeFile(files[i], c.buf)));
    try {
      let results;
      if (engine === 'openai') {
        results = new Array(files.length);
        let next = 0;
        await Promise.all([0, 1, 2].map(async () => {
          for (let i = next++; i < files.length; i = next++) results[i] = await api.transcribe(key, files[i], { language: lang, model: s.transcribeModel });
        }));
      } else {
        const t0 = Date.now();
        results = await local.transcribe(files, { language: lang, model: s.localModel, onProgress: (q) => send('proc:progress', { id, kind: 'part', idx: p.idx, p: q }) });
        const audioSec = chunks.reduce((a, c) => a + (c.buf.length - 44) / 32000, 0);
        if (audioSec > 20) {
          const rtf = (Date.now() - t0) / 1000 / audioSec;
          const cur = readSettings();
          cur.localSpeed = typeof cur.localSpeed === 'number' ? cur.localSpeed * 0.6 + rtf * 0.4 : rtf;
          writeSettings(cur);
          await updateMeta(id, (x) => { x.localWorkMs = (x.localWorkMs || 0) + (Date.now() - t0); });
        }
      }
      const segments = [];
      const langs = {};
      results.forEach((r, i) => {
        (r.segments || []).forEach((sg) => segments.push({ start: sg.start + chunks[i].start, end: sg.end + chunks[i].start, text: String(sg.text).trim(), lang: r.language || null }));
        if (r.language) langs[r.language] = (langs[r.language] || 0) + 1;
      });
      const language = Object.keys(langs).sort((a, b) => langs[b] - langs[a])[0] || null;
      return { text: segments.map((x) => x.text).join(' '), segments, language };
    } finally {
      files.forEach((f) => fsp.rm(f, { force: true }).catch(() => {}));
    }
  };
  const worker = async () => {
    for (;;) {
      const p = todo.shift();
      if (!p) return;
      await updateMeta(id, (x) => { const q = x.parts.find((y) => y.idx === p.idx); if (q) q.status = 'transcribing'; });
      try {
        const r = await runOne(p);
        await updateMeta(id, (x) => {
          const q = x.parts.find((y) => y.idx === p.idx);
          if (!q) return;
          q.status = 'done';
          q.text = r.text;
          q.segments = (r.segments || []).map((sg) => ({ start: sg.start * 1000 + p.startMs, end: sg.end * 1000 + p.startMs, text: sg.text.trim(), lang: sg.lang || undefined }));
          if (!x.language && r.language) x.language = r.language;
          x.engine = engine;
          x.segments = x.parts.filter((y) => y.status === 'done').flatMap((y) => y.segments || []).sort((a, b) => a.start - b.start);
        });
      } catch (err) {
        await updateMeta(id, (x) => { const q = x.parts.find((y) => y.idx === p.idx); if (q) { q.status = 'error'; q.error = String(err.message || err); } });
      }
    }
  };
  await Promise.all(engine === 'local' ? [worker()] : [worker(), worker()]); // local: one at a time (CPU)

  m = await readMeta(id);
  if (m.status !== 'processing') return; // still recording: more parts will come
  if (m.parts.some((p) => p.status === 'saved' || p.status === 'transcribing')) return;
  if (m.parts.some((p) => p.status === 'error')) {
    await updateMeta(id, (x) => { x.status = 'error'; });
    notify(id, 'error');
    return;
  }

  // 2) title + summary + next steps
  if (s.summary && key && m.segments.length && !m.summary) {
    await updateMeta(id, (x) => { x.step = 'summary'; });
    try {
      const fullText = m.segments.map((sg) => sg.text).join(' ');
      const r = await api.summarize(key, fullText, { model: s.summaryModel, uiLang: uiLangFor(s), language: m.language });
      await updateMeta(id, (x) => {
        x.summary = r.summary || '';
        x.nextSteps = Array.isArray(r.next_steps) ? r.next_steps : [];
        if (!x.title && r.title) x.title = r.title;
      });
    } catch (err) {
      await updateMeta(id, (x) => { x.summaryError = String(err.message || err); });
    }
  }
  await updateMeta(id, (x) => { x.status = 'done'; x.step = null; });

  // 3) optional upload to the user's own server
  if (s.vpsAutoUpload && s.vpsUrl) await runUpload(id);
  notify(id, 'done');
}

function uiLangFor(s) {
  if (s.uiLang) return s.uiLang;
  const l = (app.getLocale() || 'en').slice(0, 2);
  return ['pt', 'he', 'en'].includes(l) ? l : (l === 'iw' ? 'he' : 'en');
}

async function runUpload(id) {
  const s = readSettings();
  if (!s.vpsUrl) return { ok: false, error: 'no-url' };
  await updateMeta(id, (x) => { x.upload = { status: 'uploading', at: Date.now() }; });
  try {
    const m = await readMeta(id);
    const r = await uploader.upload(s.vpsUrl, vpsToken(), recDir(id), m);
    await updateMeta(id, (x) => { x.upload = { status: 'done', at: Date.now(), url: r.url || null }; });
    return { ok: true, url: r.url || null };
  } catch (err) {
    await updateMeta(id, (x) => { x.upload = { status: 'error', at: Date.now(), error: String(err.message || err) }; });
    return { ok: false, error: String(err.message || err) };
  }
}

const NOTIFY = {
  pt: { done: 'Transcrição pronta', error: 'Algumas partes não foram transcritas',
    meetingTitle: 'Reunião detectada · {app}', meetingBody: 'Clique para gravar e transcrever.',
    endedTitle: '{app} parou de usar o microfone', endedBody: 'Clique para parar a gravação.' },
  en: { done: 'Transcript ready', error: 'Some parts could not be transcribed',
    meetingTitle: 'Meeting detected · {app}', meetingBody: 'Click to record and transcribe.',
    endedTitle: '{app} stopped using the microphone', endedBody: 'Click to stop recording.' },
  he: { done: 'התמלול מוכן', error: 'חלק מהקטעים לא תומללו',
    meetingTitle: 'זוהתה פגישה · {app}', meetingBody: 'לחצו כדי להקליט ולתמלל.',
    endedTitle: '{app} הפסיק להשתמש במיקרופון', endedBody: 'לחצו כדי לעצור את ההקלטה.' },
};
const liveNotes = new Set(); // keep a reference so clicks still arrive

/* ───────────── meeting detection ───────────── */
let meetingApp = null;          // app that triggered the current recording
const lastOffer = new Map();    // app -> time of the last offer (no spam)
function onMicChange({ started, stopped }) {
  if (!readSettings().detectMeetings || !Notification.isSupported()) return;
  const t = NOTIFY[uiLangFor(readSettings())] || NOTIFY.en;
  if (!isRecording && started.length) {
    const appName = started[0];
    if (Date.now() - (lastOffer.get(appName) || 0) < 10 * 60 * 1000) return;
    lastOffer.set(appName, Date.now());
    const n = new Notification({ title: t.meetingTitle.replace('{app}', appName), body: t.meetingBody, silent: false });
    liveNotes.add(n);
    n.on('click', () => { liveNotes.delete(n); meetingApp = appName; showWindow(); send('nav:record', { app: appName }); });
    n.on('close', () => liveNotes.delete(n));
    n.show();
  }
  if (isRecording && meetingApp && stopped.includes(meetingApp)) {
    const appName = meetingApp;
    const n = new Notification({ title: t.endedTitle.replace('{app}', appName), body: t.endedBody, silent: false });
    liveNotes.add(n);
    n.on('click', () => { liveNotes.delete(n); showWindow(); send('nav:stop'); });
    n.on('close', () => liveNotes.delete(n));
    n.show();
  }
}
async function notify(id, kind) {
  if (!Notification.isSupported()) return;
  const m = await readMeta(id).catch(() => null);
  const t = NOTIFY[uiLangFor(readSettings())] || NOTIFY.en;
  const n = new Notification({ title: t[kind], body: (m && m.title) || 'Binovar Recorder', silent: false });
  n.on('click', () => { showWindow(); send('nav:open', id); });
  n.show();
}

/* ───────────── boot ───────────── */

app.whenReady().then(async () => {
  if (IS_MAC && app.dock) app.dock.hide();
  if (process.platform === 'win32') app.setAppUserModelId('ai.binovar.recorder');
  setupCapture();
  createWindow();
  createTray();
  try { meetings.start(onMicChange); } catch (err) { console.error('meetings', err); }
  // Resume anything left half-done (e.g. app closed while transcribing).
  try {
    const dir = recordingsDir();
    for (const name of await fsp.readdir(dir)) {
      const f = path.join(dir, name, 'recording.json');
      if (!fs.existsSync(f)) continue;
      const m = JSON.parse(await fsp.readFile(f, 'utf8'));
      if (m.status === 'recording') { m.status = 'processing'; await writeMeta(m); }
      if (m.status === 'processing') {
        m.parts.forEach((p) => { if (p.status === 'transcribing') p.status = 'saved'; });
        await writeMeta(m);
        queueTranscription(m.id);
      }
    }
  } catch { /* first run */ }
  // Opening the app shows the window (on Mac it also lives in the menu bar).
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(showWindow, 200));
  else setTimeout(showWindow, 200);
});

app.on('before-quit', () => { quitting = true; });
app.on('activate', () => showWindow()); // Mac: opening the app again from Finder/Launchpad
app.on('window-all-closed', (e) => e.preventDefault());
