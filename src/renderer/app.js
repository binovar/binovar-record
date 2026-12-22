/*
 * Binovar Recorder — interface.
 * Open source under the GNU AGPL v3 (see LICENSE). Copyright (c) 2026 Binovar — https://binovar.ai
 */
(function () {
  const APP_VERSION = 'v.1.2.3';
  console.log('%cBinovar Recorder ' + APP_VERSION + ' · binovar.ai', 'color:#c9a4ff;font-weight:600');

  const REPO_URL = 'https://github.com/binovar/binovar-record';
  const KEY_URL = 'https://platform.openai.com/api-keys';
  const WEB_URL = 'https://record.binovar.ai/?utm_source=desktop&utm_medium=app&utm_campaign=open_core';
  const ARC = 704; // circumference of the ring (r = 112)
  const PART_MS = 3 * 60 * 1000;

  const $ = (id) => document.getElementById(id);
  const api = window.rec;
  let S = {};          // settings
  let L = I18N.en;     // texts
  let lang = 'en';
  let view = 'vHome';
  let history = [];
  let recorder = null;
  let current = null;  // recording being recorded
  let markers = [];
  let detail = null;   // recording open in the detail view
  let procId = null;
  let raf = 0;

  /* ───────── helpers ───────── */
  const fmt = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0');
  };
  const t = (k, vars) => {
    let s = L[k] || I18N.en[k] || k;
    if (vars) for (const v in vars) s = s.replace('{' + v + '}', vars[v]);
    return s;
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const icon = (id, cls) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    u.setAttribute('href', '#' + id); s.appendChild(u); return s;
  };
  function dateLabel(ts) {
    const d = new Date(ts), now = new Date();
    const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    const sameDay = (a, b) => a.toDateString() === b.toDateString();
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (sameDay(d, now)) return t('today') + ', ' + time;
    if (sameDay(d, y)) return t('yesterday') + ', ' + time;
    return d.toLocaleDateString(locale(), { day: '2-digit', month: 'short' }) + ', ' + time;
  }
  const locale = () => ({ pt: 'pt-BR', en: 'en-US', he: 'he-IL' })[lang];
  const titleOf = (m) => m.title || t('untitled', { d: new Date(m.createdAt).toLocaleString(locale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) });

  let toastTimer = 0;
  function toast(msg, opts = {}) {
    const tt = $('toast');
    tt.replaceChildren(el('span', null, msg));
    if (opts.action) { const b = el('button', null, opts.action.label); b.onclick = () => { opts.action.fn(); tt.classList.remove('on'); }; tt.appendChild(b); }
    tt.className = 'toast on' + (opts.err ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => tt.classList.remove('on'), opts.ms || (opts.action ? 7000 : 2600));
  }

  /* ───────── language ───────── */
  function detectLang() {
    if (S.uiLang) return S.uiLang;
    const l = (S.systemLang || navigator.language || 'en').slice(0, 2).toLowerCase();
    if (l === 'pt') return 'pt';
    if (l === 'he' || l === 'iw') return 'he';
    return 'en';
  }
  function applyLang() {
    lang = detectLang();
    L = I18N[lang];
    document.documentElement.lang = { pt: 'pt-BR', en: 'en', he: 'he' }[lang];
    document.documentElement.dir = L.dir;
    document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t(n.getAttribute('data-t')); });
    $('sysLabel').textContent = S.platform === 'darwin' ? t('systemMac') : t('system');
    $('sKey').placeholder = t('apiKeyPh');
    $('sVpsUrl').placeholder = t('vpsUrlPh');
    $('sVpsToken').placeholder = S.hasVpsToken ? '•••••••• (' + t('vpsTokenSaved') + ')' : t('vpsTokenPh');
    setHint();
    renderLists();
    if (view === 'vDetail' && detail) renderDetail(detail);
    if (view === 'vProc' && procId) api.get(procId).then(renderProc);
  }

  /* ───────── navigation ───────── */
  function show(v) {
    view = v;
    document.querySelectorAll('.view').forEach((n) => n.classList.toggle('on', n.id === v));
    $('menu').classList.remove('on');
    if (v !== 'vDetail') { const p = $('player'); if (!p.paused) p.pause(); }
  }
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => show('vHome')));
  $('bGear').onclick = $('bGear2').onclick = () => { fillSettings(); show('vSettings'); };
  $('bAll').onclick = $('bSeeAll').onclick = () => show('vAll');
  $('bMin').onclick = () => api.win.minimize();
  $('bClose').onclick = () => api.win.close();

  function openRecording(m) {
    if (['processing', 'error', 'needs-key'].includes(m.status) && !(m.segments || []).length) { procId = m.id; renderProc(m); show('vProc'); return; }
    if (m.status === 'processing') { procId = m.id; renderProc(m); show('vProc'); return; }
    if (m.status === 'recording') { show('vHome'); return; }
    openDetail(m);
  }

  /* ───────── sources ───────── */
  function renderChips() {
    document.querySelectorAll('.chip[data-src]').forEach((c) => c.classList.toggle('on', !!(S.sources || {})[c.dataset.src]));
  }
  document.querySelectorAll('.chip[data-src]').forEach((c) => c.addEventListener('click', async () => {
    const src = { ...(S.sources || {}) };
    src[c.dataset.src] = !src[c.dataset.src];
    S = await api.settings.set({ sources: src });
    renderChips();
  }));

  /* ───────── lists ───────── */
  function statusBadge(m) {
    if (m.status === 'recording') return el('span', 'badge r', t('recordingNow'));
    if (m.status === 'done') return el('span', 'badge', t('transcribed'));
    if (m.status === 'error') return el('span', 'badge e', t('failed'));
    if (m.status === 'needs-key') return el('span', 'badge w', t('needsKey'));
    return el('span', 'badge w', t('processing'));
  }
  function itemNode(m, i) {
    const it = el('div', 'item');
    const th = el('div', 'thumb t' + ((i % 4) + 1));
    th.appendChild(icon(m.sources && m.sources.screen ? 'scr' : 'spk'));
    const meta = el('div', 'meta');
    const tb = el('b', null, titleOf(m)); tb.dir = 'auto'; meta.appendChild(tb);
    const sub = el('span', null, dateLabel(m.createdAt) + (m.sources && m.sources.screen ? ' · ' + t('withScreen') : ''));
    sub.appendChild(statusBadge(m));
    meta.appendChild(sub);
    it.append(th, meta, el('div', 'dur', fmt(m.durationMs || 0)));
    it.onclick = () => openRecording(m);
    return it;
  }
  function renderLists() {
    const rc = $('recent'); rc.replaceChildren();
    const recent = history.slice(0, 2);
    if (!recent.length) rc.appendChild(el('div', 'emptymsg', t('empty')));
    recent.forEach((m, i) => rc.appendChild(itemNode(m, i)));
    $('bSeeAll').style.visibility = history.length > 2 ? 'visible' : 'hidden';
    const al = $('allList'); al.replaceChildren();
    if (!history.length) al.appendChild(el('div', 'emptymsg', t('empty')));
    history.forEach((m, i) => al.appendChild(itemNode(m, i)));
  }
  async function refreshList() { history = await api.list(); renderLists(); }

  /* ───────── recording ───────── */
  function setHint() {
    const h = $('hint');
    if (!recorder || recorder.state === 'idle') { h.textContent = t('pickSources'); return; }
    h.replaceChildren();
    const st = el('span', null, '● ' + (recorder.state === 'paused' ? t('paused') : t('recording')));
    st.style.color = recorder.state === 'paused' ? '#ffd38a' : '#ff7a93';
    h.append(st, document.createTextNode(' · ' + t('part') + ' ' + Math.max(1, recorder.part()) + ' · ' + t('ringHint')));
  }

  async function startRecording() {
    const sources = { ...(S.sources || {}) };
    if (!sources.mic && !sources.system && !sources.screen) { toast(t('errNoSource'), { err: true }); return; }
    $('bRec').setAttribute('disabled', '');
    try {
      const p = await api.perm.prepare(sources);
      if (!p.ok) return permError(p.reason);
      recorder = new BinovarRecorder();
      let meta = null;
      const queue = [];
      const info = await recorder.start(sources, {
        onPart: async (part, blob) => {
          while (!meta) await new Promise((r) => setTimeout(r, 50));
          const buf = await blob.arrayBuffer();
          await api.savePart(meta.id, part, buf);
        },
        onScreenChunk: async (buf) => {
          while (!meta) await new Promise((r) => setTimeout(r, 50));
          await api.appendScreen(meta.id, buf);
        },
        onWarn: (w) => {
          if (w === 'sysAudio') toast(t('errSysAudio'), { err: true, ms: 9000, action: { label: t('openSystemSettings'), fn: () => api.perm.openSettings('screen') } });
          if (w === 'ended' && recorder && recorder.state !== 'idle') stopRecording();
        },
      });
      meta = await api.create({ sources, speechLang: S.speechLang, mime: info.mime });
      current = meta;
      markers = [];
      enterRecordingUI(sources);
      refreshList();
    } catch (e) {
      console.error(e);
      recorder = null;
      permError(e.code || 'mic');
    } finally {
      $('bRec').removeAttribute('disabled');
    }
  }
  function permError(reason) {
    toast(reason === 'mic' ? t('errMic') : t('errScreen'), { err: true, ms: 9000, action: { label: t('openSystemSettings'), fn: () => api.perm.openSettings(reason === 'mic' ? 'mic' : 'screen') } });
  }

  function enterRecordingUI(sources) {
    $('idleBox').style.display = 'none';
    $('recentBox').style.display = 'none';
    $('recBox').style.display = '';
    $('mMic').style.display = sources.mic ? '' : 'none';
    $('mSys').style.display = sources.system ? '' : 'none';
    $('disc').classList.remove('idle', 'paused');
    $('discMic').style.display = 'none';
    $('wave').style.display = '';
    $('bGear').style.visibility = 'hidden';
    setHint();
    loop();
  }
  function exitRecordingUI() {
    cancelAnimationFrame(raf);
    $('idleBox').style.display = '';
    $('recentBox').style.display = '';
    $('recBox').style.display = 'none';
    $('disc').classList.add('idle');
    $('discMic').style.display = '';
    $('wave').style.display = 'none';
    $('time').textContent = '00:00';
    $('arc').style.strokeDashoffset = ARC;
    $('bGear').style.visibility = '';
    $('pauseIcon').setAttribute('href', '#pause');
    setHint();
  }

  let lastTick = '';
  let lastPart = 0;
  function loop() {
    if (!recorder || recorder.state === 'idle') return;
    const ms = recorder.elapsed();
    const label = fmt(ms);
    $('time').textContent = label;
    const pm = window.BINOVAR_PART_MS || PART_MS;
    $('arc').style.strokeDashoffset = ARC - ARC * ((ms % pm) / pm);
    const lv = recorder.levels();
    $('mMic').querySelector('u').style.width = Math.round(lv.mic * 100) + '%';
    $('mSys').querySelector('u').style.width = Math.round(lv.sys * 100) + '%';
    const bars = $('wave').children;
    for (let i = 0; i < bars.length; i++) {
      const v = recorder.state === 'paused' ? 0.12 : Math.max(0.12, lv.bars[i] || 0);
      bars[i].style.height = Math.round(10 + v * 60) + 'px';
    }
    if (label !== lastTick) { lastTick = label; api.tick((recorder.state === 'paused' ? '❚❚ ' : '● ') + label); }
    if (recorder.part() !== lastPart) { lastPart = recorder.part(); setHint(); }
    raf = requestAnimationFrame(loop);
  }

  async function stopRecording() {
    if (!recorder || recorder.state === 'idle') return;
    $('bStop').setAttribute('disabled', '');
    const r = recorder;
    cancelAnimationFrame(raf);
    const total = await r.stop();
    api.tick('');
    const m = await api.finish(current.id, { durationMs: total, markers });
    recorder = null;
    $('bStop').removeAttribute('disabled');
    exitRecordingUI();
    procId = m.id;
    renderProc(m);
    show('vProc');
    refreshList();
  }

  $('bRec').onclick = startRecording;
  $('bStop').onclick = stopRecording;
  $('bPause').onclick = () => {
    if (!recorder) return;
    if (recorder.state === 'recording') { recorder.pause(); $('pauseIcon').setAttribute('href', '#play'); $('disc').classList.add('paused'); }
    else { recorder.resume(); $('pauseIcon').setAttribute('href', '#pause'); $('disc').classList.remove('paused'); }
    setHint();
  };
  $('bMark').onclick = () => {
    if (!recorder) return;
    markers.push(Math.round(recorder.elapsed()));
    $('bMark').classList.add('on'); setTimeout(() => $('bMark').classList.remove('on'), 600);
    toast(t('marked') + ' · ' + fmt(recorder.elapsed()));
  };

  /* ───────── processing ───────── */
  const live = {}; // id -> { kind: 'model'|'part', idx, p }
  function renderProc(m) {
    if (!m) return;
    const parts = m.parts || [];
    const done = parts.filter((p) => p.status === 'done').length;
    const total = Math.max(parts.length, 1);
    const lp = live[m.id];
    const partial = lp && lp.kind === 'part' && parts.some((p) => p.idx === lp.idx && p.status === 'transcribing') ? lp.p : 0;
    let pct = Math.round(((done + partial) / total) * (m.step === 'summary' ? 100 : 92));
    if (m.status === 'done') pct = 100;
    $('procPct').textContent = pct + '%';
    $('procArc').style.strokeDashoffset = ARC - ARC * (pct / 100);
    $('procTitle').textContent = titleOf(m);
    $('procSub').textContent = fmt(m.durationMs || 0) + ' ' + t('ofAudio') + ' · ' + parts.length + ' ' + t('parts');

    const bar = $('procParts'); bar.replaceChildren();
    parts.forEach((p) => bar.appendChild(el('i', p.status === 'done' ? 'ok' : p.status === 'transcribing' ? 'now' : '')));

    const steps = $('procSteps'); steps.replaceChildren();
    const step = (cls, text) => {
      const s = el('div', 'step ' + cls);
      const d = el('span', 'd');
      if (cls === 'ok') d.appendChild(icon('chk'));
      if (cls === 'err') d.appendChild(icon('alert'));
      s.append(d, el('span', null, text));
      steps.appendChild(s);
    };
    step('ok', t('stepSaved'));
    const isLocal = (m.engine || S.engineResolved) === 'local';
    if (m.step === 'model') step('now', t('stepModel', { p: Math.round(((lp && lp.kind === 'model') ? lp.p : 0) * 100) }));
    const failed = parts.some((p) => p.status === 'error');
    const allDone = done === parts.length && parts.length > 0;
    const cur = parts.find((p) => p.status === 'transcribing');
    step(failed ? 'err' : allDone ? 'ok' : 'now', failed ? t('partsFailed') : allDone ? t('stepTranscribeDone') : t(isLocal ? 'stepLocal' : 'stepTranscribe', { a: cur ? cur.idx + 1 : Math.min(done + 1, total), b: parts.length || 1 }) + (isLocal && partial ? ' · ' + Math.round(partial * 100) + '%' : ''));
    if (S.summary && S.hasApiKey) step(m.summary ? 'ok' : m.step === 'summary' ? 'now' : '', t('stepSummary'));
    if (S.vpsUrl) step(m.upload && m.upload.status === 'done' ? 'ok' : m.upload && m.upload.status === 'uploading' ? 'now' : '', t('stepUpload'));

    const nt = $('procNotice'); nt.replaceChildren();
    if (m.status === 'needs-key') nt.appendChild(notice(t('needKeyTitle'), t('needKeyText'), t('goSettings'), () => { fillSettings(); show('vSettings'); }));
    if (m.status === 'error') {
      const firstErr = (parts.find((p) => p.error) || {}).error || m.error || '';
      nt.appendChild(notice(t('partsFailed'), firstErr, t('retry'), async () => { const r = await api.retry(m.id); renderProc(r); }));
    }
  }
  function notice(title, text, btn, fn) {
    const n = el('div', 'notice');
    if (title) n.appendChild(el('b', null, title));
    if (text) n.appendChild(el('span', null, text));
    if (btn) { const b = el('button', null, btn); b.onclick = fn; n.appendChild(b); }
    return n;
  }

  /* ───────── transcript ───────── */
  let tab = 'tx';
  let playlist = [];     // [{url, startMs, durationMs}]
  let playIdx = 0;

  async function openDetail(m) {
    detail = m;
    tab = 'tx';
    await renderDetail(m);
    await loadPlaylist(m);
    show('vDetail');
  }

  function renderDetail(m) {
    $('dTitle').textContent = titleOf(m);
    $('dTitle').dir = 'auto'; $('mTitle').dir = 'auto'; $('procTitle').dir = 'auto';
    $('dTitle').contentEditable = 'false';
    $('dSub').textContent = dateLabel(m.createdAt) + ' · ' + fmt(m.durationMs || 0) + langLabel(m);
    $('mTitle').textContent = titleOf(m);
    document.querySelectorAll('#tabs span').forEach((s) => s.classList.toggle('on', s.dataset.tab === tab));
    $('pTx').classList.toggle('on', tab === 'tx');
    $('pSum').classList.toggle('on', tab === 'sum');
    $('pNext').classList.toggle('on', tab === 'next');

    const n = $('dNotice'); n.replaceChildren();
    if (m.engine === 'local' && m.localWorkMs && m.durationMs && m.localWorkMs > m.durationMs && (S.engineResolved === 'local')) {
      n.appendChild(notice('', t('slowNotice', { a: fmt(m.localWorkMs), b: fmt(m.durationMs) }), t('useOpenai'), () => { fillSettings(); show('vSettings'); }));
    }
    if (m.status === 'error') n.appendChild(notice(t('partsFailed'), '', t('retry'), async () => { const r = await api.retry(m.id); procId = r.id; renderProc(r); show('vProc'); }));

    // transcript (with markers)
    const tx = $('pTx'); tx.replaceChildren();
    const segs = m.segments || [];
    if (!segs.length) tx.appendChild(el('div', 'muted', t('noTranscript')));
    const marks = (m.markers || []).slice().sort((a, b) => a - b);
    let mi = 0;
    segs.forEach((s) => {
      while (mi < marks.length && marks[mi] <= s.start) {
        const mk = el('div', 'seg'); const em = el('em', 'mk', fmt(marks[mi])); mk.append(em, el('p', null, '⚑ ' + t('marked')));
        const at = marks[mi]; mk.onclick = () => seek(at); tx.appendChild(mk); mi++;
      }
      const row = el('div', 'seg'); row.dataset.start = s.start; row.dataset.end = s.end;
      const tp = el('p', null, s.text); tp.dir = 'auto';
      row.append(el('em', null, fmt(s.start)), tp);
      row.onclick = () => seek(s.start);
      tx.appendChild(row);
    });

    const sum = $('pSum'); sum.replaceChildren();
    if (m.summary) { const d = el('div', 'sumtxt', m.summary); d.dir = 'auto'; sum.appendChild(d); }
    else sum.appendChild(el('div', 'muted', m.summaryError || (!S.hasApiKey ? t('summaryNeedsKey') : S.summary ? (m.status === 'done' ? t('noSummary') : t('processing') + '…') : t('noSummary'))));

    const nx = $('pNext'); nx.replaceChildren();
    if (m.nextSteps && m.nextSteps.length) { const ul = el('ul', 'next'); m.nextSteps.forEach((x) => { const li = el('li', null, x); li.dir = 'auto'; ul.appendChild(li); }); nx.appendChild(ul); }
    else nx.appendChild(el('div', 'muted', m.summary ? t('noNext') : (!S.hasApiKey ? t('summaryNeedsKey') : S.summary ? '' : t('noSummary'))));

    updateUploadBtn(m);
    $('menu').querySelector('[data-act=screen]').style.display = m.screenFile ? '' : 'none';
    $('menu').querySelector('[data-act=retry]').style.display = m.status === 'error' ? '' : 'none';
  }
  function updateUploadBtn(m) {
    const b = $('bUpload'), lb = $('uploadLabel');
    b.style.display = S.vpsUrl ? '' : 'none';
    b.removeAttribute('disabled');
    const u = m.upload;
    if (u && u.status === 'uploading') { lb.textContent = t('uploading'); b.setAttribute('disabled', ''); }
    else if (u && u.status === 'done') lb.textContent = t('uploaded');
    else lb.textContent = t('upload');
  }
  function langLabel(m) {
    const set = [...new Set((m.segments || []).map((x) => x.lang).filter(Boolean))];
    const list = set.length ? set : (m.language ? [m.language] : []);
    return list.length ? ' · ' + list.slice(0, 3).map(langName).join(' + ') : '';
  }
  const langName = (c) => ({ pt: 'Português', en: 'English', he: 'עברית', es: 'Español', fr: 'Français' })[c] || c;

  document.querySelectorAll('#tabs span').forEach((s) => s.addEventListener('click', () => { tab = s.dataset.tab; renderDetail(detail); }));

  function transcriptTxt(m) {
    return (m.segments || []).map((s) => '[' + fmt(s.start) + '] ' + s.text).join('\n');
  }
  function fullTxt(m) {
    let out = titleOf(m) + '\n' + dateLabel(m.createdAt) + ' · ' + fmt(m.durationMs || 0) + '\n\n';
    if (m.summary) out += t('tabSummary') + '\n' + m.summary + '\n\n';
    if (m.nextSteps && m.nextSteps.length) out += t('tabNext') + '\n' + m.nextSteps.map((x) => '- ' + x).join('\n') + '\n\n';
    out += t('tabTranscript') + '\n' + transcriptTxt(m) + '\n\n— Binovar Recorder · binovar.ai\n';
    return out;
  }
  function srt(m) {
    const ts = (ms) => { const d = new Date(Math.max(0, Math.round(ms))); return String(Math.floor(ms / 3600000)).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ':' + String(d.getUTCSeconds()).padStart(2, '0') + ',' + String(d.getUTCMilliseconds()).padStart(3, '0'); };
    return (m.segments || []).map((s, i) => (i + 1) + '\n' + ts(s.start) + ' --> ' + ts(s.end) + '\n' + s.text + '\n').join('\n');
  }

  $('bCopy').onclick = async () => {
    const m = detail;
    const text = tab === 'sum' ? (m.summary || '') : tab === 'next' ? (m.nextSteps || []).map((x) => '- ' + x).join('\n') : transcriptTxt(m);
    await api.copy(text);
    toast(t('copied'));
  };
  $('bExport').onclick = () => api.exportFile(detail.id, 'txt', fullTxt(detail));
  $('bUpload').onclick = async () => {
    $('uploadLabel').textContent = t('uploading'); $('bUpload').setAttribute('disabled', '');
    const r = await api.upload(detail.id);
    if (r.ok) toast(t('uploaded')); else toast(t('uploadFail') + ': ' + r.error, { err: true, ms: 6000 });
  };

  $('bMenu').onclick = (e) => { e.stopPropagation(); $('menu').classList.toggle('on'); };
  document.addEventListener('click', (e) => { if (!$('menu').contains(e.target)) $('menu').classList.remove('on'); });
  $('menu').addEventListener('click', async (e) => {
    const act = e.target.dataset && e.target.dataset.act;
    if (!act) return;
    $('menu').classList.remove('on');
    const m = detail;
    if (act === 'txt') api.exportFile(m.id, 'txt', fullTxt(m));
    if (act === 'srt') api.exportFile(m.id, 'srt', srt(m));
    if (act === 'folder') api.openFolder(m.id);
    if (act === 'screen') api.openFolder(m.id);
    if (act === 'retry') { const r = await api.retry(m.id); procId = r.id; renderProc(r); show('vProc'); }
    if (act === 'rename') {
      const h = $('dTitle'); h.contentEditable = 'true'; h.focus();
      document.getSelection().selectAllChildren(h);
      const done = async () => { h.contentEditable = 'false'; h.removeEventListener('blur', done); const v = h.textContent.trim(); if (v && v !== m.title) { detail = await api.rename(m.id, v); refreshList(); renderDetail(detail); } };
      h.addEventListener('blur', done);
      h.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); h.blur(); } if (ev.key === 'Escape') { h.textContent = titleOf(m); h.blur(); } };
    }
    if (act === 'delete') {
      const ok = await api.remove(m.id, { yes: t('delYes'), no: t('delNo'), detail: t('delDetail') });
      if (ok) { detail = null; await refreshList(); show('vHome'); }
    }
  });

  /* ───────── player (plays the parts one after another) ───────── */
  const player = $('player');
  async function loadPlaylist(m) {
    playlist = [];
    for (const p of (m.parts || [])) playlist.push({ url: await api.fileUrl(m.id, p.file), startMs: p.startMs, durationMs: p.durationMs });
    playIdx = 0;
    player.src = playlist.length ? playlist[0].url : '';
    updatePlayer();
  }
  function totalMs() { return detail ? detail.durationMs || 0 : 0; }
  function nowMs() { return playlist[playIdx] ? playlist[playIdx].startMs + player.currentTime * 1000 : 0; }
  function seek(ms) {
    let i = playlist.findIndex((p) => ms >= p.startMs && ms < p.startMs + p.durationMs);
    if (i < 0) i = playlist.length - 1;
    if (i < 0) return;
    const go = () => { player.currentTime = Math.max(0, (ms - playlist[i].startMs) / 1000); player.play(); };
    if (i !== playIdx) { playIdx = i; player.src = playlist[i].url; player.addEventListener('loadedmetadata', go, { once: true }); }
    else go();
  }
  player.addEventListener('ended', () => {
    if (playIdx < playlist.length - 1) { playIdx++; player.src = playlist[playIdx].url; player.play(); }
    else updatePlayer();
  });
  player.addEventListener('timeupdate', updatePlayer);
  player.addEventListener('play', updatePlayer);
  player.addEventListener('pause', updatePlayer);
  function updatePlayer() {
    const now = nowMs(), tot = totalMs();
    $('mTime').textContent = fmt(now) + ' / ' + fmt(tot);
    $('mProg').style.width = (tot ? Math.min(100, (now / tot) * 100) : 0) + '%';
    $('playIcon').setAttribute('href', player.paused ? '#play' : '#pause');
    // highlight the current line
    if (view !== 'vDetail' || player.paused) return;
    let curRow = null;
    $('pTx').querySelectorAll('.seg[data-start]').forEach((r) => {
      const on = now >= +r.dataset.start && now < +r.dataset.end;
      r.classList.toggle('cur', on);
      if (on) curRow = r;
    });
    if (curRow && !curRow.dataset.seen) { curRow.dataset.seen = '1'; curRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  $('bPlay').onclick = () => { if (!playlist.length) return; if (player.paused) player.play(); else player.pause(); };
  $('scrub').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - r.left) / r.width;
    if (document.documentElement.dir === 'rtl') x = 1 - x;
    seek(x * totalMs());
  };

  /* ───────── settings ───────── */
  function seg2(id, val) { $(id).querySelectorAll('span').forEach((s) => s.classList.toggle('on', s.dataset.v === val)); }
  function fillSettings() {
    $('sKey').value = '';
    $('sKey').placeholder = S.hasApiKey ? S.apiKeyHint : t('apiKeyPh');
    const ks = $('sKeyState');
    ks.className = 'ok'; ks.replaceChildren();
    if (S.hasApiKey) { ks.append(icon('chk'), document.createTextNode(t('valid'))); ks.querySelector('svg').style.cssText = 'width:12px;height:12px;stroke-width:3'; }
    seg2('sUiLang', lang);
    seg2('sSpeech', S.speechLang || 'auto');
    $('sSummary').classList.toggle('on', !!S.summary);
    $('sFolder').textContent = S.recordingsDirResolved || '';
    $('sVpsUrl').value = S.vpsUrl || '';
    $('sVpsToken').value = '';
    $('sVpsToken').placeholder = S.hasVpsToken ? '•••••••• (' + t('vpsTokenSaved') + ')' : t('vpsTokenPh');
    $('sVpsAuto').classList.toggle('on', !!S.vpsAutoUpload);
    $('sModelT').value = S.transcribeModel || 'whisper-1';
    $('sModelS').value = S.summaryModel || 'gpt-4o-mini';
    $('sVersion').textContent = APP_VERSION;
    const eng = S.engineResolved || 'local';
    seg2('sEngine', eng);
    $('engineHelp').textContent = eng === 'local' ? (S.local && S.local.available ? t('localHelp') : t('localUnavailable')) : t('openaiHelp');
    $('localBox').style.display = eng === 'local' ? '' : 'none';
    seg2('sModel', S.localModel || 'light');
    renderModelState();
    $('summaryHelp').style.display = S.hasApiKey ? 'none' : '';
    $('sDetect').classList.toggle('on', S.detectMeetings !== false);
    const hv = (S.hardware && S.hardware.verdict) || 'ok';
    $('hwBox').className = 'hw ' + hv;
    $('hwBox').style.display = eng === 'local' && S.local && S.local.available ? '' : 'none';
    $('hwText').textContent = t(hv === 'good' ? 'hwGood' : hv === 'weak' ? 'hwWeak' : 'hwOk');
    $('hwUse').style.display = hv === 'weak' ? '' : 'none';
  }
  const dl = {}; // model key -> progress while downloading
  function renderModelState() {
    const key = S.localModel || 'light';
    const ready = S.local && S.local.models && S.local.models[key] && S.local.models[key].ready;
    const st = $('modelState'), b = $('modelBtn');
    if (dl[key] != null) { st.textContent = t('modelDownloading', { p: Math.round(dl[key] * 100) }); b.style.display = 'none'; }
    else if (ready) { st.textContent = '✓ ' + t('modelReady'); b.style.display = 'none'; }
    else { st.textContent = t('modelMissing'); b.style.display = S.local && S.local.available ? '' : 'none'; }
  }
  async function downloadModel(key) {
    if (dl[key] != null) return;
    dl[key] = 0; renderModelState();
    const r = await api.downloadModel(key);
    delete dl[key];
    if (r.ok) S = r.settings; else toast(r.error, { err: true, ms: 6000 });
    renderModelState();
  }
  $('sEngine').addEventListener('click', async (e) => { const v = e.target.dataset.v; if (!v) return; S = await api.settings.set({ engine: v }); fillSettings(); });
  $('sModel').addEventListener('click', async (e) => { const v = e.target.dataset.v; if (!v) return; S = await api.settings.set({ localModel: v }); fillSettings(); });
  $('hwUse').onclick = async () => {
    S = await api.settings.set({ engine: 'openai' }); fillSettings();
    if (!S.hasApiKey) $('sKey').focus();
  };
  $('modelBtn').onclick = () => downloadModel(S.localModel || 'light');
  api.on('local:progress', ({ key, p }) => { if (p < 1) dl[key] = p; if (view === 'vSettings') renderModelState(); });
  api.on('proc:progress', (x) => {
    live[x.id] = x;
    if (view === 'vProc' && procId === x.id) { const m = history.find((h) => h.id === x.id); if (m) renderProc(m); }
  });

  /* Transcription input: decode the part (webm/opus), resample to 16 kHz mono and cut it
     into ~30 s pieces at the quietest moment. Each piece gets its own language detection,
     so a conversation that switches language (e.g. Portuguese → Hebrew) is transcribed right. */
  function wavBytes(samples) {
    const wav = new DataView(new ArrayBuffer(44 + samples.length * 2));
    const str = (o, x) => { for (let i = 0; i < x.length; i++) wav.setUint8(o + i, x.charCodeAt(i)); };
    str(0, 'RIFF'); wav.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
    wav.setUint32(24, 16000, true); wav.setUint32(28, 32000, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
    str(36, 'data'); wav.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) { const v = Math.max(-1, Math.min(1, samples[i])); wav.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
    return wav.buffer;
  }
  function cutPoints(x, sr) {
    const MIN = 20 * sr, MAX = 30 * sr, FR = Math.round(0.1 * sr);
    const cuts = [0];
    let pos = 0;
    while (x.length - pos > MAX) {
      let best = pos + MAX, bestE = Infinity;
      for (let i = pos + MIN; i + FR <= pos + MAX; i += FR) {
        let e = 0; for (let j = i; j < i + FR; j++) e += x[j] * x[j];
        if (e < bestE) { bestE = e; best = i + (FR >> 1); }
      }
      cuts.push(best); pos = best;
    }
    cuts.push(x.length);
    return cuts;
  }
  api.on('convert:wav', async ({ id, bytes }) => {
    try {
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const decoded = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(ab);
      const len = Math.max(1, Math.ceil(decoded.duration * 16000));
      const off = new OfflineAudioContext(1, len, 16000);
      const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
      const x = (await off.startRendering()).getChannelData(0);
      const cuts = cutPoints(x, 16000);
      const chunks = [];
      for (let i = 0; i < cuts.length - 1; i++) chunks.push({ start: cuts[i] / 16000, bytes: wavBytes(x.subarray(cuts[i], cuts[i + 1])) });
      api.convertDone(id, chunks, null);
    } catch (e) {
      api.convertDone(id, null, String(e && e.message || e));
    }
  });
  let keyTimer = 0;
  $('sKey').addEventListener('input', () => {
    clearTimeout(keyTimer);
    const v = $('sKey').value.trim();
    const ks = $('sKeyState');
    if (!v) { ks.replaceChildren(); return; }
    ks.className = 'ok wait'; ks.textContent = t('checking');
    keyTimer = setTimeout(async () => {
      const r = await api.settings.testKey(v);
      if (r.ok) {
        S = await api.settings.set({ apiKey: v });
        fillSettings();
        // recordings waiting for a key can now be transcribed
        for (const m of history.filter((x) => x.status === 'needs-key')) api.retry(m.id);
      } else { ks.className = 'ok bad'; ks.textContent = t('invalid'); }
    }, 600);
  });
  $('sUiLang').addEventListener('click', async (e) => { const v = e.target.dataset.v; if (!v) return; S = await api.settings.set({ uiLang: v }); applyLang(); fillSettings(); });
  $('sSpeech').addEventListener('click', async (e) => { const v = e.target.dataset.v; if (!v) return; S = await api.settings.set({ speechLang: v }); seg2('sSpeech', v); });
  $('sSummary').onclick = async () => { S = await api.settings.set({ summary: !S.summary }); fillSettings(); };
  $('sDetect').onclick = async () => { S = await api.settings.set({ detectMeetings: S.detectMeetings === false }); fillSettings(); };
  $('sVpsAuto').onclick = async () => { S = await api.settings.set({ vpsAutoUpload: !S.vpsAutoUpload }); fillSettings(); };
  $('sFolderBtn').onclick = async () => { S = await api.settings.pickDir(); fillSettings(); refreshList(); };
  $('sVpsUrl').addEventListener('change', async () => { S = await api.settings.set({ vpsUrl: $('sVpsUrl').value.trim() }); });
  $('sVpsToken').addEventListener('change', async () => { const v = $('sVpsToken').value.trim(); if (!v) return; S = await api.settings.set({ vpsToken: v }); fillSettings(); });
  $('sModelT').addEventListener('change', async () => { S = await api.settings.set({ transcribeModel: $('sModelT').value.trim() || 'whisper-1' }); });
  $('sModelS').addEventListener('change', async () => { S = await api.settings.set({ summaryModel: $('sModelS').value.trim() || 'gpt-4o-mini' }); });
  $('sVpsTest').onclick = async () => {
    const url = $('sVpsUrl').value.trim();
    const tok = $('sVpsToken').value.trim();
    if (url !== (S.vpsUrl || '')) S = await api.settings.set({ vpsUrl: url });
    if (tok) S = await api.settings.set({ vpsToken: tok });
    const r = await api.testVps();
    toast(r.ok ? t('vpsOk') : t('uploadFail') + ': ' + r.error, { err: !r.ok, ms: 5000 });
  };
  $('keyWhere').onclick = () => api.openExternal(KEY_URL);
  $('repoLink').onclick = () => api.openExternal(REPO_URL);
  $('siteLink').onclick = () => api.openExternal('https://binovar.ai');
  $('webTry').onclick = () => api.openExternal(WEB_URL);
  document.querySelectorAll('.credit b').forEach((b) => { b.style.cursor = 'pointer'; b.onclick = () => api.openExternal('https://binovar.ai'); });

  /* ───────── live updates from the main process ───────── */
  api.on('recording:changed', (m) => {
    const i = history.findIndex((x) => x.id === m.id);
    if (i >= 0) history[i] = m; else history.unshift(m);
    renderLists();
    if (view === 'vProc' && procId === m.id) {
      renderProc(m);
      if (m.status === 'done') setTimeout(() => { if (view === 'vProc' && procId === m.id) openDetail(m); }, 700);
    }
    if (view === 'vDetail' && detail && detail.id === m.id) {
      const partsChanged = (detail.parts || []).length !== (m.parts || []).length;
      detail = m; renderDetail(m);
      if (partsChanged) loadPlaylist(m);
    }
  });
  api.on('nav:open', async (id) => { const m = await api.get(id); if (m) openRecording(m); });
  // From the "Meeting detected" notification: record mic + computer audio.
  api.on('nav:record', async () => {
    if (recorder && recorder.state !== 'idle') return;
    show('vHome');
    S = await api.settings.set({ sources: { ...(S.sources || {}), mic: true, system: true } });
    renderChips();
    startRecording();
  });
  api.on('nav:stop', () => { if (recorder && recorder.state !== 'idle') { show('vHome'); stopRecording(); } });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && view !== 'vHome' && !e.target.isContentEditable) show('vHome');
  });

  /* ───────── boot ───────── */
  (async function boot() {
    S = await api.settings.get();
    applyLang();
    renderChips();
    await refreshList();
  })();
})();
