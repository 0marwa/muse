// video: plays the song "in its head" frame by frame, runs the same sand / liquid / ascii as live,
// and writes an mp4 with the song as sound. faster than real time, no lag, no dropped frames

import { Muxer, ArrayBufferTarget, FileSystemWritableFileStreamTarget } from '../vendor/mp4-muxer.mjs';
import { listener } from './tiles.js';
import { Sand, ModeMixer } from './sand.js';
import { renderTo } from './render.js';
import { Liquid } from './liquid.js';
import { asciiLines, asciiDraw } from './ascii.js';
import { Vibes, feeler } from './vibes.js';

export const videoOk = () => 'VideoEncoder' in window && 'AudioEncoder' in window;

const SIM_HZ = 60; // live runs the physics ~60 times a sec, so we do too

// setTimeout gets slowed down a lot in background tabs, this doesnt as much
const ch = new MessageChannel();
const queue = [];
ch.port1.onmessage = () => queue.shift()?.();
const breathe = () => new Promise((r) => { queue.push(r); ch.port2.postMessage(0); });

async function pickVideoCodec(width, height, fps, bitrate) {
  // high profile first, then simpler ones
  for (const codec of ['avc1.640034', 'avc1.640033', 'avc1.640028', 'avc1.4d0034', 'avc1.42003e']) {
    const cfg = { codec, width, height, bitrate, framerate: fps, latencyMode: 'quality', avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch {}
  }
  throw new Error(`this browser cant make ${width}x${height} video, try 1080`);
}

async function pickAudioCodec(sampleRate, numberOfChannels) {
  for (const [codec, mux] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
    const cfg = { codec, sampleRate, numberOfChannels, bitrate: 192000 };
    try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { cfg, mux }; } catch {}
  }
  return null; // no sound then, still makes the video
}

// one look = something that moves with the sound and draws a square
function makeLook(look, P, S) {
  const sq = document.createElement('canvas');
  sq.width = sq.height = S;
  const fromLiquid = look === 'liquid' || (look === 'ascii' && P.asciiFrom === 'liquid');

  let liquid = null, sand = null, mixer = null, vibes = null;
  if (look === 'vibes') {
    vibes = new Vibes(P.grains);
    sand = vibes.sand;
  } else if (fromLiquid) {
    liquid = new Liquid(look === 'liquid' ? sq : document.createElement('canvas'));
    if (liquid.broken) throw new Error('liquid needs webgl2');
    liquid.cv.width = liquid.cv.height = S;
  } else {
    sand = new Sand(P.grains);
    mixer = new ModeMixer();
  }
  const ctx = look === 'liquid' ? null : sq.getContext('2d');
  const img = look === 'sand' || look === 'vibes' ? ctx.createImageData(S, S) : null;
  const px = img && new Uint32Array(img.data.buffer);

  return {
    canvas: sq,
    hear(feel, dt) { vibes?.hear(feel, dt, P); },
    step(peaks, drive, dt) {
      if (vibes) vibes.step(dt, P);
      else if (liquid) liquid.update(peaks, drive, dt, P, false);
      else {
        mixer.update(peaks, P);
        sand.step(mixer.active(P.modes), drive, P);
      }
    },
    draw() {
      if (look === 'sand' || look === 'vibes') { renderTo(px, S, sand, P); ctx.putImageData(img, 0, 0); }
      else if (look === 'liquid') liquid.draw(P);
      else asciiDraw(ctx, asciiLines(liquid ? { waves: liquid.waves(P) } : { sand }, P), P, S);
    },
  };
}

// song = from decodeSong. out = a file to write into (chrome) or null to get a blob back
export async function makeVideo({ song, P, look, width, height, fps, from, to, out, onProgress, signal }) {
  const S = Math.min(width, height);
  const t0 = Math.max(0, from), t1 = Math.min(song.duration, to);
  const frames = Math.max(1, Math.round((t1 - t0) * fps));
  const bitrate = Math.round(width * height * fps * 0.2); // grains are busy, they need a lot of bits

  const vcfg = await pickVideoCodec(width, height, fps, bitrate);
  const nch = Math.min(2, song.buf.numberOfChannels);
  const acfg = await pickAudioCodec(song.rate, nch);

  const target = out ? new FileSystemWritableFileStreamTarget(out) : new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: fps },
    audio: acfg ? { codec: acfg.mux, numberOfChannels: nch, sampleRate: song.rate } : undefined,
    fastStart: out ? false : 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let failed = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (failed = e) });
  venc.configure(vcfg);

  // the sound goes in first, its quick
  if (acfg) {
    const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (failed = e) });
    aenc.configure(acfg.cfg);
    const a = Math.floor(t0 * song.rate), b = Math.floor(t1 * song.rate), CH = 4096;
    const chans = [...Array(nch)].map((_, c) => song.buf.getChannelData(c));
    for (let i = a; i < b; i += CH) {
      const n = Math.min(CH, b - i);
      const data = new Float32Array(n * nch);
      chans.forEach((d, c) => data.set(d.subarray(i, i + n), c * n));
      const ad = new AudioData({ format: 'f32-planar', sampleRate: song.rate, numberOfFrames: n, numberOfChannels: nch, timestamp: Math.round(((i - a) / song.rate) * 1e6), data });
      aenc.encode(ad);
      ad.close();
    }
    await aenc.flush();
    aenc.close();
  }

  // the picture: same physics as live, in a frame the size of the video
  const lk = makeLook(look, P, S);
  const frame = document.createElement('canvas');
  frame.width = width;
  frame.height = height;
  const fctx = frame.getContext('2d');
  const hear = listener(song.mono, song.rate);
  const feel = feeler(song.mono, song.rate);
  const sub = Math.max(1, Math.round(SIM_HZ / fps));
  let drive = 0;

  // start a bit early so the sand is already moving at the first frame
  for (let t = Math.max(0, t0 - 1); t < t0; t += 1 / fps) {
    const { rms, peaks } = hear(t);
    lk.hear(feel(t), 1 / fps);
    for (let k = 0; k < sub; k++) {
      drive += (Math.min(1.5, rms * P.gain) - drive) * 0.15;
      lk.step(peaks.slice(0, P.modes), drive, 1 / fps / sub);
    }
  }

  const started = performance.now();
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) break;
    if (failed) break;
    const { rms, peaks } = hear(t0 + i / fps);
    lk.hear(feel(t0 + i / fps), 1 / fps);
    for (let k = 0; k < sub; k++) {
      drive += (Math.min(1.5, rms * P.gain) - drive) * 0.15;
      lk.step(peaks.slice(0, P.modes), drive, 1 / fps / sub);
    }
    lk.draw();
    fctx.fillStyle = P.bg;
    fctx.fillRect(0, 0, width, height);
    fctx.drawImage(lk.canvas, (width - S) / 2, (height - S) / 2, S, S);
    const vf = new VideoFrame(frame, { timestamp: Math.round((i / fps) * 1e6), duration: Math.round(1e6 / fps) });
    venc.encode(vf, { keyFrame: i % (fps * 2) === 0 });
    vf.close();
    while (venc.encodeQueueSize > 6) await new Promise((r) => venc.addEventListener('dequeue', r, { once: true }));
    if (i % 2 === 0) {
      const spent = (performance.now() - started) / 1000;
      onProgress?.((i + 1) / frames, (spent / (i + 1)) * (frames - i - 1));
      await breathe();
    }
  }

  if (failed) { try { venc.close(); } catch {} throw failed; }
  if (signal?.aborted) {
    try { venc.close(); } catch {}
    if (out) await out.abort?.();
    return null;
  }
  await venc.flush();
  venc.close();
  muxer.finalize();
  if (out) { await out.close(); return true; }
  return new Blob([target.buffer], { type: 'video/mp4' });
}
