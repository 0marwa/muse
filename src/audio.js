export class AudioEngine {
  constructor(player) {
    this.player = player;
    this.ctx = null;
    this.mode = null; // file, mic or tone
  }

  ensure() {
    if (this.ctx) return;
    const c = (this.ctx = new AudioContext());
    this.an = c.createAnalyser();
    this.an.fftSize = 16384;
    this.an.smoothingTimeConstant = 0.5;
    this.f = new Float32Array(this.an.frequencyBinCount);
    this.td = new Float32Array(this.an.fftSize);
    this.elSrc = c.createMediaElementSource(this.player);
    // bass only, short window, no smoothing: for finding kicks
    this.low = c.createBiquadFilter();
    this.low.type = 'lowpass';
    this.low.frequency.value = 150;
    this.bassAn = c.createAnalyser();
    this.bassAn.fftSize = 1024;
    this.low.connect(this.bassAn);
    this.btd = new Float32Array(this.bassAn.fftSize);
    // highs only (hats, shakers): for shimmer
    this.hp = c.createBiquadFilter();
    this.hp.type = 'highpass';
    this.hp.frequency.value = 4000;
    this.hiAn = c.createAnalyser();
    this.hiAn.fftSize = 1024;
    this.hp.connect(this.hiAn);
    this.monitor = c.createGain();
    this.monitor.connect(c.destination);
  }

  _feed(node) { node.connect(this.an); node.connect(this.low); node.connect(this.hp); }

  _reset() {
    try { this.elSrc.disconnect(); } catch {}
    try { this.an.disconnect(); } catch {}
    if (this.osc) { this.osc.stop(); this.osc.disconnect(); this.osc = null; }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micSrc.disconnect();
      this.micStream = null;
    }
  }

  async useFile() {
    this.ensure(); this._reset();
    this._feed(this.elSrc);
    this.an.connect(this.monitor);
    this.mode = 'file';
    await this.ctx.resume();
  }

  async useMic(deviceId) {
    this.ensure(); this._reset(); this.player.pause();
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    });
    this.micSrc = this.ctx.createMediaStreamSource(this.micStream);
    this._feed(this.micSrc); // dont send to speakers or it feeds back
    this.mode = 'mic';
    await this.ctx.resume();
  }

  async useTone(hz) {
    this.ensure(); this._reset(); this.player.pause();
    const o = (this.osc = this.ctx.createOscillator());
    o.frequency.value = hz;
    const g = this.ctx.createGain();
    g.gain.value = 0.2;
    o.connect(g); this._feed(g);
    this.an.connect(this.monitor);
    o.start();
    this.mode = 'tone';
    await this.ctx.resume();
  }

  setTone(hz) {
    if (this.osc) this.osc.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.02);
  }

  stop() {
    if (this.ctx) this._reset();
    this.player.pause();
    this.mode = null;
  }

  // loudness + the k loudest frequencies
  analyse(k, minHz = 40, maxHz = 6000) {
    const { an, f, td } = this;
    an.getFloatFrequencyData(f);
    an.getFloatTimeDomainData(td);
    let rms = 0;
    for (let i = 0; i < td.length; i++) rms += td[i] * td[i];
    rms = Math.sqrt(rms / td.length);

    const peaks = findPeaks(f, this.ctx.sampleRate / an.fftSize, k, minHz, maxHz);

    // bass energy for the kick finder
    this.bassAn.getFloatTimeDomainData(this.btd);
    let bass = 0;
    for (let i = 0; i < this.btd.length; i++) bass += this.btd[i] * this.btd[i];
    bass /= this.btd.length;
    this.hiAn.getFloatTimeDomainData(this.btd);
    let high = 0;
    for (let i = 0; i < this.btd.length; i++) high += this.btd[i] * this.btd[i];
    high = Math.sqrt(high / this.btd.length);
    return { rms, peaks, bass, high };
  }
}

// the k loudest frequencies in a spectrum (db per bin), shared by live + tiles
export function findPeaks(f, binHz, k, minHz = 40, maxHz = 6000) {
  const lo = Math.max(2, Math.floor(minHz / binHz));
  const hi = Math.min(f.length - 3, Math.ceil(maxHz / binHz));
  const cand = [];
  for (let i = lo; i <= hi; i++) {
    const v = f[i];
    if (v > -85 && v > f[i - 1] && v >= f[i + 1] && v > f[i - 2] && v >= f[i + 2]) cand.push(i);
  }
  cand.sort((a, b) => f[b] - f[a]);

  const peaks = [];
  for (const i of cand) {
    // more precise hz between bins
    const a = f[i - 1], b = f[i], c = f[i + 1];
    const d = (a - 2 * b + c) || 1e-9;
    const hz = (i + 0.5 * (a - c) / d) * binHz;
    const amp = Math.pow(10, b / 20);
    if (peaks.length && amp < peaks[0].amp * 0.03) break; // too quiet vs the loudest one
    if (peaks.every((p) => Math.abs(p.hz - hz) > 20)) peaks.push({ hz, amp });
    if (peaks.length >= k) break;
  }
  return peaks;
}
