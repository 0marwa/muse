// tiles: drop a song, it reads the whole thing at once and makes a tile
// every time the pattern changes. tiles keep the raw pattern so any style can be
// applied after, nothing is baked until export

import { findPeaks } from './audio.js';
import { Sand, ModeMixer } from './sand.js';
import { toSVG, toCanvas } from './render.js';
import { Liquid, trackNotes, noteName } from './liquid.js';
import { asciiLines, asciiCanvas, asciiSVG, asciiText } from './ascii.js';

const FFT = 16384; // same as the live analyser
const HOP = 0.1; // seconds between frames
const RATE = 48000; // what most macs run at, and what video audio wants
const SETTLE = 260; // sand steps to settle a tile from scratch

// ---------- reading the song ----------

// plain radix 2 fft, in place
function makeFFT(n) {
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
  return (re, im) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const tr = re[b] * cos[k] - im[b] * sin[k];
          const ti = re[b] * sin[k] + im[b] * cos[k];
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  };
}

// listens to a song like the live analyser does, but at any moment you ask for
export function listener(mono, rate) {
  const fft = makeFFT(FFT);
  const win = new Float64Array(FFT); // blackman, like the analyser
  for (let i = 0; i < FFT; i++) win[i] = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / FFT) + 0.08 * Math.cos((4 * Math.PI * i) / FFT);
  const re = new Float64Array(FFT), im = new Float64Array(FFT);
  const smooth = new Float64Array(FFT / 2), db = new Float32Array(FFT / 2);
  const binHz = rate / FFT;
  // the sound right before time t: loudness + up to 12 loudest notes
  return (t) => {
    const end = Math.round(t * rate);
    let rms = 0;
    for (let i = 0; i < FFT; i++) {
      const v = mono[end - FFT + i] || 0;
      rms += v * v;
      re[i] = v * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let i = 0; i < FFT / 2; i++) {
      smooth[i] = 0.5 * smooth[i] + (0.5 * Math.hypot(re[i], im[i])) / FFT;
      db[i] = 20 * Math.log10(smooth[i] + 1e-12);
    }
    return { t, rms: Math.sqrt(rms / FFT), peaks: findPeaks(db, binHz, 12) };
  };
}

export async function decodeSong(file) {
  const buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  const len = buf.length, ch = buf.numberOfChannels;
  const mono = new Float32Array(len);
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) mono[i] += d[i] / ch;
  }
  return { buf, mono, rate: RATE, duration: len / RATE };
}

// song file -> list of frames {t, rms, peaks}, same numbers the live analyser gives
export async function readSong(file, onProgress) {
  const song = await decodeSong(file);
  const hear = listener(song.mono, RATE);
  const frames = [];
  const total = Math.max(1, Math.floor(song.duration / HOP));
  for (let n = 1; n <= total; n++) {
    frames.push(hear(n * HOP));
    if (n % 40 === 0) { onProgress?.(n / total); await new Promise((r) => setTimeout(r)); }
  }
  onProgress?.(1);
  return { frames, song };
}

// frames -> tiles. runs the same mixers as live, so tiles match what you'd see playing it
export function findTiles(frames, P) {
  const per = HOP * 60; // live runs ~60 frames a sec, we do 10
  const morph = 1 - (1 - P.morph) ** per;
  const ease = 1 - 0.85 ** per;
  const Pm = { ...P, morph };
  const mixer = new ModeMixer();
  const slots = [];
  const seen = new Set();
  const out = [];
  let drive = 0, cur = null, since = 0, done = false;

  for (const f of frames) {
    const peaks = f.peaks.slice(0, P.modes);
    drive += (Math.min(1.5, f.rms * P.gain) - drive) * ease;
    mixer.update(peaks, Pm);
    trackNotes(slots, peaks, morph);
    // the whole blend counts, not just the loudest note, or a heavy bass makes every tile the same
    const mix = mixer.active(P.modes).filter((e) => e.w > 0.2);
    const key = mix.length ? mix.map((e) => e.key).sort().join(' ') : null;
    if (key !== cur) { cur = key; since = f.t; done = false; }
    if (!key || done || drive < 0.05 || f.t - since < P.tileHold - 1e-6) continue;
    done = true;
    if (P.skipDup && seen.has(key)) continue;
    seen.add(key);
    const live = slots.filter((s) => s.amp > 0.01).map((s) => ({ hz: s.hz, amp: s.amp }));
    const top = live.slice().sort((a, b) => b.amp - a.amp)[0];
    out.push({ t: since, key: mixer.dominant().key, sig: key, note: top ? noteName(top.hz) : '-', modes: mixer.active(P.modes), slots: live });
  }
  return out;
}

// ---------- drawing a tile ----------

let liq = null;
const liquid = () => (liq ||= new Liquid(document.createElement('canvas')));
export const liquidOk = () => !liquid().broken;

// sand needs to shake into place, so keep it per tile until the physics change
function settled(tile, st) {
  const k = [st.grains, st.shake, st.pull, st.body].join();
  if (tile.sandKey === k) return tile.sand;
  const sand = new Sand(st.grains);
  for (let i = 0; i < SETTLE; i++) sand.step(tile.modes, 1, st);
  sand.step(tile.modes, 0, st); // last pass just to know who's still shaking
  tile.sand = sand;
  tile.sandKey = k;
  return sand;
}

function aim(tile, st) {
  const l = liquid();
  l.slots = tile.slots.map((s) => ({ ...s }));
  l.t = 0;
  return l;
}

const lettersOf = (tile, st) => asciiLines(st.asciiFrom === 'liquid' ? { waves: aim(tile, st).waves(st, true) } : { sand: settled(tile, st) }, st);

export function drawTile(tile, st, S, transparent = false) {
  if (st.treat === 'ascii') return asciiCanvas(lettersOf(tile, st), st, S, transparent);
  if (st.treat === 'liquid') return aim(tile, st).raster(st, S, transparent, true);
  return toCanvas(settled(tile, st), st, S, transparent);
}

export function tileSVG(tile, st) {
  if (st.treat === 'ascii') return asciiSVG(lettersOf(tile, st), st);
  if (st.treat === 'liquid') return aim(tile, st).svg(st).svg;
  return toSVG(settled(tile, st), st).svg;
}

export const tileText = (tile, st) => asciiText(lettersOf(tile, st));

const usesLiquid = (st) => st.treat === 'liquid' || (st.treat === 'ascii' && st.asciiFrom === 'liquid');
export const tileTag = (tile, st) => (usesLiquid(st) ? tile.note.replace('#', 's') : tile.key.replace('+', 'p').replace(/-$/, 'm'));

// ---------- saving ----------

// tiny zip writer (no compression, svg + png dont shrink much anyway)
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export async function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const data = new Uint8Array(f.data instanceof Blob ? await f.data.arrayBuffer() : enc.encode(f.data));
    const name = enc.encode(f.name);
    const crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, name.length, true);
    parts.push(head, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, off, true);
    central.push(c, name);
    off += 30 + name.length + data.length;
  }
  const size = central.reduce((a, p) => a + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

// remember the folder you picked so next time it goes straight there
const idb = () => new Promise((ok, no) => {
  const r = indexedDB.open('muse', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
export async function remember(key, val) {
  try {
    const db = await idb();
    db.transaction('kv', 'readwrite').objectStore('kv').put(val, key);
  } catch {}
}
export async function recall(key) {
  try {
    const db = await idb();
    return await new Promise((ok) => {
      const r = db.transaction('kv').objectStore('kv').get(key);
      r.onsuccess = () => ok(r.result || null);
      r.onerror = () => ok(null);
    });
  } catch { return null; }
}
