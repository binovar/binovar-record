/*
 * Meeting detection: notices when another app starts using the microphone
 * (Zoom, Teams, Meet in the browser, WhatsApp, FaceTime…) so the app can offer
 * to record. Nothing is recorded until the user clicks.
 *
 * • Windows: the system keeps, per app, when it last started/stopped using the
 *   microphone (CapabilityAccessManager). "Stopped = 0" means "using it now".
 * • macOS 14.2+: a tiny helper (native/mic-watch.swift) lists the processes whose
 *   audio input is running, via Core Audio.
 */
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const KNOWN = [
  [/zoom/i, 'Zoom'], [/teams/i, 'Microsoft Teams'], [/webex|ciscocollab|atmgr/i, 'Webex'],
  [/whatsapp/i, 'WhatsApp'], [/facetime/i, 'FaceTime'], [/slack/i, 'Slack'], [/discord/i, 'Discord'],
  [/skype/i, 'Skype'], [/telegram/i, 'Telegram'], [/signal/i, 'Signal'], [/gotomeeting|g2m/i, 'GoTo Meeting'],
  [/chrome/i, 'Google Chrome'], [/msedge|edgemac|microsoftedge/i, 'Microsoft Edge'], [/firefox/i, 'Firefox'],
  [/safari/i, 'Safari'], [/brave/i, 'Brave'], [/opera/i, 'Opera'], [/thebrowser|arc\b/i, 'Arc'], [/vivaldi/i, 'Vivaldi'],
];
// Never offer to record for these (ourselves, dictation, system services).
const IGNORE = [/binovar/i, /electron/i, /^com\.apple\.(?!facetime)/i, /siri/i, /dictation/i, /speechrecogn/i, /coreaudiod/i, /nvidia broadcast/i];

function friendly(id) {
  for (const [re, name] of KNOWN) if (re.test(id)) return name;
  let base = String(id).replace(/\.exe$/i, '').split(/[\\/#]/).filter(Boolean).pop() || String(id);
  if (/^[\w-]+(\.[\w-]+){2,}$/.test(base)) base = base.split('.').pop(); // bundle id → last part
  return base.replace(/_[a-z0-9]{13}$/i, '');
}
const ignored = (id) => IGNORE.some((re) => re.test(id));

/* ---------- Windows ---------- */
const WIN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';
function winInUse() {
  return new Promise((resolve) => {
    execFile('reg', ['query', WIN_KEY, '/s'], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      resolve(err || !out ? [] : parseReg(out));
    });
  });
}
function parseReg(out) {
      const apps = [];
      let key = null, start = 0, stop = -1;
      const flush = () => { if (key && start > 0 && stop === 0) apps.push(key); };
      for (const line of out.split(/\r?\n/)) {
        if (/^HKEY_/i.test(line)) { flush(); key = line.split('\\').pop(); start = 0; stop = -1; continue; }
        const m = line.match(/^\s+(LastUsedTimeStart|LastUsedTimeStop)\s+REG_QWORD\s+0x([0-9a-f]+)/i);
        if (m) { const v = parseInt(m[2], 16); if (m[1] === 'LastUsedTimeStart') start = v; else stop = v; }
      }
      flush();
      return apps.filter((a) => a !== 'NonPackaged');
}

/* ---------- macOS ---------- */
function macHelperPath() {
  const c = [path.join(process.resourcesPath || '', 'bin', 'mic-watch'), path.join(__dirname, '..', 'bin', 'mac', 'mic-watch')];
  return c.find((p) => fs.existsSync(p)) || null;
}

/**
 * start(onChange) — onChange({ started: [names], stopped: [names], active: [names] }) whenever
 * the set of apps using the microphone changes. Returns a stop() function.
 */
function start(onChange) {
  let current = new Map(); // id -> name
  const update = (ids) => {
    const next = new Map();
    for (const id of ids) if (id && !ignored(id)) next.set(id, friendly(id));
    const started = [...next.keys()].filter((k) => !current.has(k)).map((k) => next.get(k));
    const stopped = [...current.keys()].filter((k) => !next.has(k)).map((k) => current.get(k));
    current = next;
    if (started.length || stopped.length) onChange({ started: [...new Set(started)], stopped: [...new Set(stopped)], active: [...new Set(next.values())] });
  };

  if (process.platform === 'win32') {
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return; busy = true;
      try { update(await winInUse()); } finally { busy = false; }
    }, 4000);
    return () => clearInterval(timer);
  }

  if (process.platform === 'darwin') {
    const bin = macHelperPath();
    if (!bin) return () => {};
    let child = null, stopped = false, buf = '';
    const run = () => {
      child = spawn(bin, [], { stdio: ['ignore', 'pipe', 'ignore'] });
      child.stdout.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          // "pid|bundle.id,pid|bundle.id" — an empty line means nobody is using the mic
          update(line ? line.split(',').map((x) => x.split('|')[1] || x.split('|')[0]) : []);
        }
      });
      child.on('exit', () => { if (!stopped) setTimeout(run, 5000); });
    };
    run();
    return () => { stopped = true; if (child) child.kill(); };
  }
  return () => {};
}

module.exports = { start, friendly, parseReg };
