/*
 * Capture engine: microphone + computer audio (+ screen, optional).
 *
 * • Both audio sources are mixed into one track (Web Audio).
 * • The audio is recorded in parts of 3 minutes. Each part is a complete file
 *   that goes to OpenAI as soon as it is saved, so the transcript advances
 *   while you record and no part comes near the 25 MB limit.
 * • The screen (if chosen) is recorded to a single video file with the mixed
 *   audio, written to disk in small chunks while recording.
 */
(function () {
  const PART_MS = 3 * 60 * 1000;
  const AUDIO_BPS = 32000; // 3 min ≈ 0.7 MB

  function pickMime(list) {
    for (const t of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
    return '';
  }

  class Recorder {
    constructor() {
      this.state = 'idle';
      this.elapsedBefore = 0;
      this.runStart = 0;
      this.partIdx = 0;
      this.partStartMs = 0;
      this.pending = [];
      this.screenChain = Promise.resolve();
    }

    elapsed() {
      return this.elapsedBefore + (this.state === 'recording' ? performance.now() - this.runStart : 0);
    }

    /** sources: {mic, system, screen}. onPart(part, blob) / onScreenChunk(arrayBuffer) return promises. */
    async start(sources, { onPart, onScreenChunk, onWarn }) {
      this.sources = sources;
      this.onPart = onPart;
      this.onScreenChunk = onScreenChunk;
      this.onWarn = onWarn || (() => {});
      this.streams = [];

      if (sources.mic) {
        try {
          this.micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        } catch (e) { const err = new Error('mic'); err.code = 'mic'; throw err; }
        this.streams.push(this.micStream);
      }
      if (sources.system || sources.screen) {
        try {
          this.dispStream = await navigator.mediaDevices.getDisplayMedia({
            audio: !!sources.system,
            video: sources.screen ? { frameRate: 30 } : { frameRate: 1, width: 320, height: 180 },
          });
        } catch (e) {
          this.stopTracks();
          const err = new Error('screen'); err.code = 'screen'; throw err;
        }
        this.streams.push(this.dispStream);
      }

      // Mix
      this.ctx = new AudioContext({ sampleRate: 48000 });
      this.dest = this.ctx.createMediaStreamDestination();
      this.anMic = this.anSys = null;
      const hook = (stream, gain) => {
        if (!stream || !stream.getAudioTracks().length) return null;
        const src = this.ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
        const g = this.ctx.createGain(); g.gain.value = gain;
        const an = this.ctx.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = 0.6;
        src.connect(g); g.connect(an); g.connect(this.dest);
        return an;
      };
      this.anMic = hook(this.micStream, 1);
      this.anSys = hook(sources.system ? this.dispStream : null, 1);
      this.anMix = this.ctx.createAnalyser(); this.anMix.fftSize = 256;
      if (this.anMic) this.anMic.connect(this.anMix);
      if (this.anSys) this.anSys.connect(this.anMix);

      if (sources.system) {
        const t = this.dispStream.getAudioTracks()[0];
        // macOS without the "System Audio Recording" permission gives an ended track.
        if (!t || t.readyState === 'ended') this.onWarn('sysAudio');
      }

      this.audioMime = pickMime(['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']);
      this.state = 'recording';
      this.runStart = performance.now();
      this.elapsedBefore = 0;
      this.partIdx = 0;
      this.startPart();

      if (sources.screen) {
        const vMime = pickMime(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']);
        const vs = new MediaStream([...this.dispStream.getVideoTracks(), ...this.dest.stream.getAudioTracks()]);
        this.screenRec = new MediaRecorder(vs, { mimeType: vMime, videoBitsPerSecond: 2500000, audioBitsPerSecond: 96000 });
        this.screenRec.ondataavailable = (e) => {
          if (!e.data || !e.data.size) return;
          this.screenChain = this.screenChain.then(() => e.data.arrayBuffer()).then((b) => this.onScreenChunk(b)).catch(() => {});
        };
        this.screenRec.start(2000);
      }

      // If the user stops sharing from the OS (or the source disappears), stop cleanly.
      if (this.dispStream) this.dispStream.getVideoTracks().forEach((t) => t.addEventListener('ended', () => this.onWarn('ended')));
      this.tickTimer = setInterval(() => this.checkRotate(), 500);
      return { mime: this.audioMime };
    }

    startPart() {
      const rec = new MediaRecorder(this.dest.stream, { mimeType: this.audioMime, audioBitsPerSecond: AUDIO_BPS });
      const chunks = [];
      const part = { idx: this.partIdx++, startMs: Math.round(this.elapsed()), mime: this.audioMime };
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const done = new Promise((resolve) => {
        rec.onstop = async () => {
          part.durationMs = Math.max(0, Math.round(this.elapsed() - part.startMs));
          const blob = new Blob(chunks, { type: this.audioMime });
          try { if (blob.size > 0) await this.onPart(part, blob); } catch (e) { console.error(e); }
          resolve();
        };
      });
      this.pending.push(done);
      rec.start(1000);
      this.partRec = rec;
      this.partStartMs = part.startMs;
    }

    checkRotate() {
      if (this.state !== 'recording') return;
      if (this.elapsed() - this.partStartMs >= (window.BINOVAR_PART_MS || PART_MS)) {
        const old = this.partRec;
        this.startPart();   // new part starts first: no audio is lost between parts
        old.stop();
      }
    }

    /** 0..1 levels for the meters and 9 bars for the wave. */
    levels() {
      const lv = (an) => {
        if (!an) return 0;
        const d = new Uint8Array(an.fftSize); an.getByteTimeDomainData(d);
        let sum = 0; for (let i = 0; i < d.length; i++) { const v = (d[i] - 128) / 128; sum += v * v; }
        return Math.min(1, Math.sqrt(sum / d.length) * 3.2);
      };
      const bars = [];
      if (this.anMix) {
        const f = new Uint8Array(this.anMix.frequencyBinCount); this.anMix.getByteFrequencyData(f);
        const pick = [3, 6, 10, 15, 21, 28, 36, 45, 55];
        for (const i of pick) bars.push(f[i] / 255);
      }
      return { mic: lv(this.anMic), sys: lv(this.anSys), bars };
    }

    part() { return this.partIdx; }

    pause() {
      if (this.state !== 'recording') return;
      this.elapsedBefore = this.elapsed();
      this.state = 'paused';
      if (this.partRec && this.partRec.state === 'recording') this.partRec.pause();
      if (this.screenRec && this.screenRec.state === 'recording') this.screenRec.pause();
    }
    resume() {
      if (this.state !== 'paused') return;
      this.runStart = performance.now();
      this.state = 'recording';
      if (this.partRec && this.partRec.state === 'paused') this.partRec.resume();
      if (this.screenRec && this.screenRec.state === 'paused') this.screenRec.resume();
    }

    async stop() {
      if (this.state === 'idle') return 0;
      if (this.state === 'paused') this.resume();
      const total = Math.round(this.elapsed());
      clearInterval(this.tickTimer);
      if (this.partRec && this.partRec.state !== 'inactive') this.partRec.stop();
      let screenDone = Promise.resolve();
      if (this.screenRec && this.screenRec.state !== 'inactive') {
        screenDone = new Promise((r) => { this.screenRec.addEventListener('stop', () => r(), { once: true }); });
        this.screenRec.stop();
      }
      this.state = 'idle';
      await Promise.all(this.pending);
      await screenDone;
      await this.screenChain;
      this.stopTracks();
      if (this.ctx) this.ctx.close().catch(() => {});
      this.pending = [];
      return total;
    }

    stopTracks() {
      (this.streams || []).forEach((s) => s.getTracks().forEach((t) => t.stop()));
      if (this.micStream) this.micStream.getTracks().forEach((t) => t.stop());
      if (this.dispStream) this.dispStream.getTracks().forEach((t) => t.stop());
    }
  }

  window.BinovarRecorder = Recorder;
})();
