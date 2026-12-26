// In-game match recorder. Captures this browser tab (game view, HUD, banners and
// tab audio) through getDisplayMedia, mixes in the microphone when enabled, and
// saves a single .webm file when stopped. Falls back to capturing the WebGL
// canvas directly on browsers without tab capture.
const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

const MIC_PREF_KEY = 'nullpoint.mic';

function loadMicPref() {
  try {
    const saved = localStorage.getItem(MIC_PREF_KEY);
    if (saved === '0') return false;
  } catch { /* storage unavailable */ }
  return true;
}

function saveMicPref(on) {
  try { localStorage.setItem(MIC_PREF_KEY, on ? '1' : '0'); } catch { /* ignore */ }
}

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export class Recorder {
  constructor({ canvas, onChange } = {}) {
    this.canvas = canvas;
    this.onChange = onChange;
    this.recorder = null;
    this.chunks = [];
    this.stopList = [];
    this.mixCtx = null;
    this.starting = false;
    this.stopping = false;
    this.startedAt = 0;
    this.micEnabled = loadMicPref();
    this.micActive = false;
    this.tabCapture = false;
  }

  get recording() {
    return !!this.recorder && !this.stopping;
  }

  get busy() {
    return this.starting || this.recording;
  }

  elapsed() {
    return this.recorder ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  setMicEnabled(on) {
    this.micEnabled = !!on;
    saveMicPref(this.micEnabled);
    this.emit({ micEnabled: this.micEnabled });
  }

  emit(extra = {}) {
    this.onChange?.({
      recording: this.recording,
      starting: this.starting,
      micEnabled: this.micEnabled,
      micActive: this.micActive,
      tabCapture: this.tabCapture,
      elapsed: this.elapsed(),
      ...extra,
    });
  }

  async start() {
    if (this.busy) return { ok: false, reason: 'busy' };
    this.starting = true;
    this.stopping = false;
    this.emit();

    // 1. Video: prefer the current tab (HUD included). Cancelling the picker
    //    aborts; an unsupported/blocked capture API falls back to the canvas.
    let display = null;
    const md = navigator.mediaDevices;
    if (md?.getDisplayMedia) {
      let cancelled = null;
      try {
        display = await md.getDisplayMedia({
          video: { frameRate: { ideal: 60, max: 60 }, displaySurface: 'browser' },
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          preferCurrentTab: true,
          selfBrowserSurface: 'include',
          surfaceSwitching: 'include',
          systemAudio: 'exclude',
        });
      } catch (err) {
        if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') cancelled = err;
        display = null;
      }
      if (cancelled) {
        this.starting = false;
        this.emit({ error: 'cancelled' });
        return { ok: false, reason: 'cancelled' };
      }
    }

    let videoStream = display;
    let videoTrack = display?.getVideoTracks?.()[0] ?? null;
    if (videoTrack) {
      this.stopList.push(display);
      this.tabCapture = true;
    } else {
      if (display) for (const t of display.getTracks()) t.stop();
      if (!this.canvas?.captureStream) {
        this.starting = false;
        this.emit({ error: 'unsupported' });
        return { ok: false, reason: 'unsupported' };
      }
      videoStream = this.canvas.captureStream(60);
      videoTrack = videoStream.getVideoTracks()[0];
      this.stopList.push(videoStream);
      this.tabCapture = false;
    }

    // 2. Microphone (optional; a denied prompt just records without it).
    let mic = null;
    if (this.micEnabled && md?.getUserMedia) {
      try {
        mic = await md.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch { mic = null; }
    }
    if (mic) this.stopList.push(mic);

    // 3. Audio mix: tab audio + mic into one track the recorder can carry.
    const audioTracks = [];
    const tabAudio = display ? display.getAudioTracks() : [];
    if (tabAudio.length || mic) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.mixCtx = new AC();
        if (this.mixCtx.state === 'suspended') this.mixCtx.resume().catch(() => {});
        const dest = this.mixCtx.createMediaStreamDestination();
        if (tabAudio.length) {
          this.mixCtx.createMediaStreamSource(new MediaStream(tabAudio)).connect(dest);
        }
        if (mic) {
          this.mixCtx.createMediaStreamSource(mic).connect(dest);
        }
        audioTracks.push(...dest.stream.getAudioTracks());
      } catch {
        this.mixCtx = null;
      }
    }

    // 4. Record.
    const stream = new MediaStream([videoTrack, ...audioTracks]);
    const mimeType = MIME_CANDIDATES.find((t) => {
      try { return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t); } catch { return false; }
    }) || '';
    let rec;
    try {
      rec = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 9_000_000,
        audioBitsPerSecond: 128_000,
      });
    } catch {
      this.teardown();
      this.starting = false;
      this.emit({ error: 'unsupported' });
      return { ok: false, reason: 'unsupported' };
    }

    this.recorder = rec;
    this.chunks = [];
    this.startedAt = performance.now();
    this.micActive = !!mic;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) this.chunks.push(e.data);
    };
    rec.onerror = () => { this.stop(); };
    rec.onstop = () => this.finish();
    // Browser "Stop sharing" button ends the recording too.
    videoTrack.addEventListener('ended', () => {
      if (this.recorder && !this.stopping) this.stop();
    });
    rec.start(1000);

    this.starting = false;
    this.emit();
    return { ok: true };
  }

  stop() {
    if (!this.recorder || this.stopping) return;
    this.stopping = true;
    try {
      if (this.recorder.state !== 'inactive') this.recorder.stop();
      else this.finish();
    } catch {
      this.finish();
    }
  }

  toggle() {
    return this.busy ? Promise.resolve(this.stop()) : this.start();
  }

  finish() {
    const rec = this.recorder;
    const chunks = this.chunks;
    const elapsed = this.elapsed();
    this.chunks = [];
    this.recorder = null;
    this.stopping = false;
    this.teardown();

    if (!chunks.length) {
      this.micActive = false;
      this.emit({ saved: null, seconds: elapsed });
      return;
    }
    const type = rec?.mimeType || 'video/webm';
    const blob = new Blob(chunks, { type });
    const name = `nullpoint-${timestamp()}.webm`;
    downloadBlob(blob, name);
    this.micActive = false;
    this.emit({ saved: name, bytes: blob.size, seconds: elapsed });
  }

  teardown() {
    for (const s of this.stopList) {
      try { for (const t of s.getTracks()) t.stop(); } catch { /* ignore */ }
    }
    this.stopList = [];
    if (this.mixCtx) {
      try { this.mixCtx.close(); } catch { /* ignore */ }
      this.mixCtx = null;
    }
    this.tabCapture = false;
  }
}