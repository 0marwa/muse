// kick finder: listens to the bass only (lowpassed), spots the "boom" moments
// energy jumps way above what it usually jumps = kick. then guesses the bpm from the gaps

export class Beat {
  constructor() { this.reset(); }

  reset() {
    this.e = [0, 0, 0]; // last bass energies
    this.flux = []; // recent jumps, to know what "normal" is
    this.last = -1; // time of last kick
    this.times = []; // recent kick times
    this.peak = 1e-6; // slow loudest bass, for the 0..1 level
    this.pulse = 0; // 1 on a kick, fades out
    this.bass = 0; // 0..1 how much bass right now
    this.bpm = 0;
    this.n = 0; // kicks so far
    this.kick = false;
  }

  // e = bass energy this frame, t = seconds, dt = frame time, sens = lower is pickier
  push(e, t, dt, sens = 1.5) {
    const [e1, e2, e3] = this.e;
    const jump = Math.max(0, e - Math.min(e1, e2, e3)); // windows overlap so look a few frames back
    this.e = [e, e1, e2];

    // decaying max so the level follows the song
    this.peak = Math.max(e, this.peak * Math.exp(-dt / 4), 1e-6);
    this.bass = Math.min(1, e / this.peak);

    // normal jump size over the last ~1.5s
    const F = this.flux;
    let mean = 0, sd = 0;
    for (const v of F) mean += v;
    mean /= F.length || 1;
    for (const v of F) sd += (v - mean) ** 2;
    sd = Math.sqrt(sd / (F.length || 1));
    F.push(jump);
    while (F.length > 1.5 / Math.max(dt, 1 / 240)) F.shift();

    this.kick = F.length > 20 &&
      jump > mean + sens * sd &&
      jump > this.peak * 0.08 && // not just noise in a quiet bit
      this.bass > 0.3 &&
      t - this.last > 0.2; // max 300 bpm

    if (this.kick) {
      this.last = t;
      this.n++;
      this.pulse = 1;
      this.times.push(t);
      if (this.times.length > 16) this.times.shift();
      this.bpm = guessBpm(this.times);
    } else {
      this.pulse *= Math.exp(-dt / 0.12);
    }
    if (t - this.last > 3) this.bpm = 0; // no kicks for a while
    return this;
  }
}

// median gap between kicks, folded into 80..180 bpm
function guessBpm(times) {
  if (times.length < 4) return 0;
  const gaps = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  gaps.sort((a, b) => a - b);
  let bpm = 60 / gaps[gaps.length >> 1];
  while (bpm < 80) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  return Math.round(bpm);
}
