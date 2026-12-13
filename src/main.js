import { AudioEngine } from './audio.js';
import { Sand, ModeMixer } from './sand.js';
import { renderTo, toSVG, toCanvas } from './render.js';
import { Liquid } from './liquid.js';
import { readSong, findTiles, drawTile, tileSVG, tileText, tileTag, liquidOk, zip, remember, recall } from './tiles.js';
import { asciiLines, asciiDraw, asciiSVG } from './ascii.js';
import { makeVideo, videoOk } from './video.js';
import { Beat } from './beat.js';
import { Vibes } from './vibes.js';

const $ = (s) => document.querySelector(s);

const P = {
  // sound
  gain: 6, modes: 3, morph: 0.12, kickSens: 1.5, kickHit: 1,
  // sand
  grains: 40000, size: 2.2, shake: 0.012, pull: 0.0012, body: 0.12, clean: 0, base: 18, family: 'auto',
  // liquid
  look: 'glossy', pattern: 'mandala', dish: 8, visc: 0.2, height: 1, shimmer: 0.6, drift: 0.03, levels: 6, line: 1.2,
  // vibes
  vBoom: 1.2, vEvery: 8, vSpin: 0.3, vShimmer: 1, vGlue: 1, vMorph: 0.35, vShapes: 'all',
  // ascii
  asciiFrom: 'sand', ramp: 'classic', chars: ' .oO@', cols: 90, density: 1,
  // shared
  fg: '#ffb8d9', bg: '#0e0d0c', transparent: false,
  autoCap: false, hold: 1.2, skipDup: true,
  // tiles
  treat: 'sand', tileHold: 0.4, dest: 'folder', format: 'svg', pngSize: 4096,
};

const PALETTES = {
  muse: ['#ffb8d9', '#0e0d0c'],
  sand: ['#d9c7a3', '#0e0d0c'],
  ink: ['#1a1917', '#f1ece2'],
  salt: ['#f4f2ea', '#1c2a47'],
  rust: ['#c4562a', '#efe6d6'],
  mono: ['#ffffff', '#000000'],
};

const player = $('#player');
const audio = new AudioEngine(player);
const sand = new Sand(P.grains);
const vibes = new Vibes(P.grains);
const mixer = new ModeMixer();
const liquid = new Liquid($('#gl'));
let frozen = false, drive = 0, songName = 'live';
const beat = new Beat();
let feel = { rms: 0, bass: 0, high: 0, t: 0 };

// controls
const syncs = []; // put the panel back in line with P (after switching tabs / reset)
function slider(parent, key, label, min, max, step, fmt = (v) => v) {
  const w = document.createElement('div');
  w.className = 'slider';
  w.innerHTML = `<label>${label}<span></span></label><input type="range" min="${min}" max="${max}" step="${step}" value="${P[key]}">`;
  const span = w.querySelector('span'), inp = w.querySelector('input');
  span.textContent = fmt(P[key]);
  inp.oninput = () => {
    P[key] = +inp.value;
    span.textContent = fmt(P[key]);
    if (key === 'grains') { sand.resize(P.grains); vibes.resize(P.grains); }
    changed(key);
  };
  syncs.push(() => { inp.value = P[key]; span.textContent = fmt(P[key]); });
  $(parent).append(w);
}
const pct = (v) => Math.round(v * 100) + '%';

slider('#soundCtl', 'gain', 'sensitivity', 1, 20, 0.5);
slider('#soundCtl', 'modes', 'notes blended', 1, 6, 1);
slider('#soundCtl', 'morph', 'morph speed', 0.01, 0.5, 0.01);
slider('#soundCtl', 'kickSens', 'kick pickiness', 0.5, 4, 0.1);
slider('#soundCtl', 'kickHit', 'kick hit', 0, 3, 0.05);

slider('#plateCtl', 'base', 'plate tension', 5, 60, 0.5, (v) => v + ' hz');
slider('#sandCtl', 'grains', 'grains', 5000, 150000, 1000, (v) => (v / 1000).toFixed(0) + 'k');
slider('#sandCtl', 'size', 'grain size', 0.6, 6, 0.1);
slider('#sandCtl', 'shake', 'shake', 0.002, 0.04, 0.001);
slider('#sandCtl', 'pull', 'settle pull', 0, 0.006, 0.0001);
slider('#sandCtl', 'body', 'line thickness', 0, 0.6, 0.01);
slider('#sandCtl', 'clean', 'clean strays', 0, 1, 0.01, pct);

slider('#liquidCtl', 'dish', 'dish size', 2, 20, 0.5, (v) => v + ' cm');
slider('#liquidCtl', 'visc', 'thickness', 0, 1, 0.01, pct);
slider('#liquidCtl', 'height', 'wave height', 0.1, 3, 0.05);
slider('#liquidCtl', 'shimmer', 'shimmer', 0, 3, 0.05, (v) => v + ' hz');
slider('#liquidCtl', 'drift', 'spin', 0, 0.3, 0.005);
slider('#liquidCtl', 'levels', 'ink lines', 2, 16, 1);
slider('#liquidCtl', 'line', 'line width', 0.3, 4, 0.1);

slider('#vibesCtl', 'vBoom', 'boom', 0, 4, 0.05);
slider('#vibesCtl', 'vEvery', 'new shape every', 0, 32, 1, (v) => (v ? v + ' kicks' : 'never'));
slider('#vibesCtl', 'vMorph', 'morph time', 0.05, 2, 0.05, (v) => v + ' s');
slider('#vibesCtl', 'vSpin', 'spin', 0, 1.5, 0.01);
slider('#vibesCtl', 'vShimmer', 'shimmer', 0, 4, 0.05);
slider('#vibesCtl', 'vGlue', 'line pull', 0.1, 3, 0.05);
slider('#vibesCtl', 'grains', 'grains', 5000, 150000, 1000, (v) => (v / 1000).toFixed(0) + 'k');
slider('#vibesCtl', 'size', 'grain size', 0.6, 6, 0.1);

slider('#asciiCtl', 'cols', 'columns', 20, 240, 1);
slider('#asciiCtl', 'density', 'density', 0.3, 3, 0.05);

slider('#capCtl', 'hold', 'capture after', 0.3, 4, 0.1, (v) => v + ' s');
slider('#tileCtl', 'tileHold', 'new tile after', 0.2, 3, 0.1, (v) => v + ' s');

const pick = (id, key, after) => ($(id).onchange = (e) => { P[key] = e.target.value; after?.(); changed(key); });
pick('#family', 'family', () => mixer.clear());
pick('#look', 'look');
pick('#vShapes', 'vShapes', () => vibes.morphTo(vibes.pickShape(P)));
pick('#asciiFrom', 'asciiFrom');
pick('#ramp', 'ramp', () => ($('#chars').hidden = P.ramp !== 'custom'));
$('#chars').value = P.chars;
$('#chars').oninput = (e) => { P.chars = e.target.value; changed('chars'); };
pick('#pattern', 'pattern');
$('#scatter').onclick = () => sand.scatter();
$('#freeze').onclick = (e) => { frozen = !frozen; e.target.classList.toggle('on', frozen); };

for (const [name, [fg, bg]] of Object.entries(PALETTES)) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.title = name;
  b.style.background = `linear-gradient(135deg, ${bg} 50%, ${fg} 50%)`;
  b.onclick = () => { P.fg = $('#fg').value = fg; P.bg = $('#bg').value = bg; changed('fg'); };
  $('#swatches').append(b);
}
$('#fg').oninput = (e) => { P.fg = e.target.value; changed('fg'); };
$('#bg').oninput = (e) => { P.bg = e.target.value; changed('bg'); };
for (const [id, k] of [['autoCap', 'autoCap'], ['skipDup', 'skipDup'], ['transparent', 'transparent'], ['tSkipDup', 'skipDup'], ['tTransparent', 'transparent']]) {
  const el = $('#' + id);
  el.checked = P[k];
  el.onchange = () => { P[k] = el.checked; changed(k); };
}

// each tab (sand / liquid / ascii) keeps its own settings. tiles uses the ones of its treatment.
// only saving + tile finding stuff is shared. gone on refresh
const SHARED = ['autoCap', 'hold', 'skipDup', 'treat', 'tileHold', 'dest', 'format', 'pngSize', 'transparent'];
const DEFAULTS = { ...P };
const LOOK = Object.keys(P).filter((k) => !SHARED.includes(k));
const grab = (src) => Object.fromEntries(LOOK.map((k) => [k, src[k]]));
const looks = {};
let lookNow = 'sand';

syncs.push(() => {
  for (const k of ['vShapes', 'family', 'look', 'asciiFrom', 'ramp', 'pattern', 'chars', 'fg', 'bg']) $('#' + k).value = P[k];
  $('#chars').hidden = P.ramp !== 'custom';
});

function applyLook(next) {
  const was = { ...P };
  Object.assign(P, next);
  syncs.forEach((f) => f());
  if (P.grains !== was.grains) { sand.resize(P.grains); vibes.resize(P.grains); }
  if (P.family !== was.family) mixer.clear();
  for (const k of LOOK) if (P[k] !== was[k]) changed(k);
}
function useLook(name) {
  if (name === lookNow) return;
  looks[lookNow] = grab(P);
  lookNow = name;
  applyLook(looks[name] || grab(DEFAULTS));
}
$('#resetBtn').onclick = () => applyLook(grab(DEFAULTS));

// views
const sandView = {
  name: 'sand',
  el: $('#cv'),
  ctx: $('#cv').getContext('2d'),
  fit(css, dpr) {
    this.el.style.width = this.el.style.height = css + 'px';
    this.S = Math.min(2048, Math.round(css * dpr));
    this.el.width = this.el.height = this.S;
    this.img = this.ctx.createImageData(this.S, this.S);
    this.buf = new Uint32Array(this.img.data.buffer);
  },
  update(peaks) {
    mixer.update(peaks, P);
    if (!frozen) sand.step(mixer.active(P.modes), drive, P, beat.pulse * P.kickHit);
  },
  draw() { renderTo(this.buf, this.S, sand, P); this.ctx.putImageData(this.img, 0, 0); },
  key() { const d = mixer.dominant(); return d ? d.key.replace('+', 'p').replace(/-$/, 'm') : null; },
  label() { return mixer.active(P.modes).map((m) => m.key).join(' ') || 'no pattern'; },
  svg() { const { svg, kept } = toSVG(sand, P); return { svg, info: (kept / 1000).toFixed(1) + 'k grains' }; },
  raster(S, transparent) { return toCanvas(sand, P, S, transparent); },
};

const liquidView = {
  name: 'liquid',
  el: $('#gl'),
  fit: (css, dpr) => liquid.fit(css, dpr),
  update(peaks, dt) { liquid.update(peaks, drive, dt, P, frozen); },
  draw() { liquid.draw(P); },
  key: () => liquid.key(),
  label: () => liquid.label(P),
  svg: () => liquid.svg(P),
  raster: (S, transparent) => liquid.raster(P, S, transparent),
};

// ascii view: runs sand or liquid underneath, shows it as letters
const fromLiquid = () => P.asciiFrom === 'liquid' && !liquid.broken;
const asciiSrc = () => (fromLiquid() ? { waves: liquid.waves(P) } : { sand });
const asciiView = {
  name: 'ascii',
  el: $('#asc'),
  ctx: $('#asc').getContext('2d'),
  fit(css, dpr) {
    this.el.style.width = this.el.style.height = css + 'px';
    this.S = this.el.width = this.el.height = Math.min(2048, Math.round(css * dpr));
  },
  under: () => (fromLiquid() ? liquidView : sandView),
  update(peaks, dt) { this.under().update(peaks, dt); },
  draw() { asciiDraw(this.ctx, asciiLines(asciiSrc(), P), P, this.S); },
  key() { return this.under().key(); },
  label() { return this.under().label(); },
  svg() { const l = asciiLines(asciiSrc(), P); return { svg: asciiSVG(l, P), info: `${[...l[0]].length}x${l.length} letters` }; },
  raster(S, transparent) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    asciiDraw(cv.getContext('2d'), asciiLines(asciiSrc(), P), P, S, transparent);
    return cv;
  },
};

// vibes view: sand that dances, not physics
const vibesView = {
  name: 'vibes',
  el: $('#vb'),
  ctx: $('#vb').getContext('2d'),
  fit: sandView.fit,
  update(peaks, dt) {
    if (frozen) return;
    vibes.hear(feel, dt, P);
    vibes.step(dt, P);
  },
  draw() { renderTo(this.buf, this.S, vibes.sand, P); this.ctx.putImageData(this.img, 0, 0); },
  key: () => vibes.key(),
  label: () => vibes.label(),
  svg() { const { svg, kept } = toSVG(vibes.sand, P); return { svg, info: (kept / 1000).toFixed(1) + 'k grains' }; },
  raster: (S, transparent) => toCanvas(vibes.sand, P, S, transparent),
};
$('#vNext').onclick = () => vibes.morphTo(vibes.pickShape(P));

// tiles view: no live canvas, the grid takes over the stage
const tilesView = { name: 'tiles', el: $('#tiles'), fit() {}, key: () => null };

const views = { sand: sandView, liquid: liquidView, ascii: asciiView, vibes: vibesView, tiles: tilesView };
let view = sandView;

// which panel sections show: live tabs show their own + live stuff, tiles shows its own + the treatment
function showPanel() {
  const look = view === tilesView ? P.treat : view.name;
  const want = [look, view === tilesView ? 'tiles' : 'live'];
  if (look === 'ascii') want.push(P.asciiFrom);
  for (const s of document.querySelectorAll('section[data-view]')) s.hidden = !want.includes(s.dataset.view);
}

function setView(name) {
  view = views[name];
  useLook(view === tilesView ? P.treat : name);
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.view === name);
  for (const v of Object.values(views)) v.el.hidden = v !== view;
  $('#hud').hidden = view === tilesView;
  showProg();
  $('#acts').hidden = view === tilesView;
  showPanel();
  if (view === tilesView && stale) { stale = false; retile(); }
  curKey = null;
  fit();
}
for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => setView(b.dataset.view);
if (liquid.broken) $('#tabs [data-view=liquid]').disabled = true;

// sources
const setSourceUI = () => {
  $('#mic').classList.toggle('on', audio.mode === 'mic');
  $('#tone').classList.toggle('on', audio.mode === 'tone');
};
async function loadFile(file) {
  if (!file || !file.type.startsWith('audio')) return;
  songName = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song';
  player.src = URL.createObjectURL(file);
  $('#songName').textContent = file.name;
  $('#songName').classList.remove('dim');
  showProg();
  scan(file); // tiles get made in the background, wherever you dropped it
  if (view === tilesView) return;
  await audio.useFile();
  setSourceUI();
  player.play();
}
$('#file').onchange = (e) => loadFile(e.target.files[0]);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); });
player.onplay = async () => { $('#playBtn').textContent = '❚❚'; if (audio.mode !== 'file') { await audio.useFile(); setSourceUI(); } };
player.onpause = () => ($('#playBtn').textContent = '▶');
$('#playBtn').onclick = () => (player.paused ? player.play() : player.pause());

// progress bar on the bottom edge of the canvas, click to jump
const showProg = () => {
  const has = !!player.src;
  $('#prog').hidden = !has || view === tilesView;
};
showProg();
const mss = (t) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00');
const seek = (e) => {
  if (!player.duration) return;
  const r = $('#bar').getBoundingClientRect();
  player.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * player.duration;
};
// click or drag along the bar
$('#bar').onpointerdown = (e) => { $('#bar').setPointerCapture(e.pointerId); $('#bar').classList.add('drag'); seek(e); };
$('#bar').onpointermove = (e) => { if ($('#bar').classList.contains('drag')) seek(e); };
$('#bar').onpointerup = $('#bar').onpointercancel = () => $('#bar').classList.remove('drag');
player.onloadedmetadata = () => ($('#tEnd').textContent = mss(player.duration));

// input picker: names only show up once the mic is allowed
const micDev = $('#micDev');
let savedDev = '';
try { savedDev = localStorage.getItem('muse.micDev') || ''; } catch {}
async function listInputs() {
  let devs = [];
  try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default'); } catch {}
  const keep = micDev.value || savedDev;
  micDev.innerHTML = '<option value="">input: default</option>' +
    devs.map((d, i) => `<option value="${d.deviceId}">input: ${(d.label || 'input ' + (i + 1)).toLowerCase()}</option>`).join('');
  if ([...micDev.options].some((o) => o.value === keep)) micDev.value = keep;
}
listInputs();
navigator.mediaDevices?.addEventListener?.('devicechange', listInputs);
async function startMic() {
  try { songName = 'mic'; await audio.useMic(micDev.value); }
  catch (e) { alert('mic blocked: ' + e.message); }
  listInputs();
}
micDev.onchange = async () => {
  try { localStorage.setItem('muse.micDev', micDev.value); } catch {}
  if (audio.mode === 'mic') { await startMic(); setSourceUI(); }
};
$('#mic').onclick = async () => {
  if (audio.mode === 'mic') audio.stop();
  else await startMic();
  setSourceUI();
};
const toneHz = () => Math.round(40 * Math.pow(3000 / 40, $('#toneHz').value / 1000));
$('#toneVal').textContent = toneHz() + ' hz';
$('#tone').onclick = async () => {
  if (audio.mode === 'tone') audio.stop();
  else { songName = 'tone'; await audio.useTone(toneHz()); }
  setSourceUI();
};
$('#toneHz').oninput = () => { $('#toneVal').textContent = toneHz() + ' hz'; audio.setTone(toneHz()); };

// canvas size
function fit() {
  const st = $('#stage');
  const css = Math.floor(Math.min(st.clientWidth - 48, st.clientHeight - 132 - 24)); // stage padding keeps room for the player + buttons
  st.style.setProperty('--css', css + 'px');
  view.fit(css, devicePixelRatio);
}
addEventListener('resize', fit);

// saving
let dir = null;
const caps = [];
const seen = new Set();
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}m${String(Math.floor(t % 60)).padStart(2, '0')}s`;
const t0 = performance.now();
const clock = () => (audio.mode === 'file' ? player.currentTime : (performance.now() - t0) / 1000);

function download(name, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function writeOut(name, data, type) {
  if (!dir) return download(name, data, type);
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

function capture(auto = false) {
  const tag = view.key() || 'x';
  const name = `muse_${view.name}_${songName}_${mmss(clock())}_${tag.replace('#', 's')}.svg`;
  const { svg, info } = view.svg();
  const cap = { name, svg };
  caps.push(cap);

  const fig = document.createElement('figure');
  fig.innerHTML = `<img src="${view.raster(240).toDataURL()}"><figcaption>${mmss(clock())}  ${tag}<br>${info}</figcaption><button title="remove">×</button>`;
  fig.querySelector('img').onclick = () => download(name, svg, 'image/svg+xml');
  fig.querySelector('button').onclick = () => { caps.splice(caps.indexOf(cap), 1); fig.remove(); count(); };
  $('#gallery').prepend(fig);
  count();
  if (!auto || dir) writeOut(name, svg, 'image/svg+xml');
}
const count = () => ($('#capCount').textContent = caps.length ? caps.length : '');

$('#snapSvg').onclick = () => capture(false);
$('#snapPng').onclick = () => {
  const name = `muse_${view.name}_${songName}_${mmss(clock())}_4k.png`;
  view.raster(4096, P.transparent).toBlob((b) => writeOut(name, b, 'image/png'), 'image/png');
};
$('#pickDir').onclick = async () => {
  if (!window.showDirectoryPicker) return alert('folder saving only works in chrome, files will just download');
  dir = await window.showDirectoryPicker({ mode: 'readwrite' });
  $('#pickDir').textContent = 'folder: ' + dir.name;
};
$('#saveAll').onclick = async () => {
  for (const c of caps) {
    await writeOut(c.name, c.svg, 'image/svg+xml');
    if (!dir) await new Promise((r) => setTimeout(r, 250));
  }
};
$('#clearCaps').onclick = () => { caps.length = 0; seen.clear(); $('#gallery').innerHTML = ''; count(); };

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (e.code === 'Space' && audio.mode === 'file') { e.preventDefault(); player.paused ? player.play() : player.pause(); }
  if (e.key === 's' && view !== tilesView) capture(false);
  if (e.key === 'f' && view !== tilesView) $('#freeze').click();
  if (e.key === '1') setView('sand');
  if (e.key === '2' && !liquid.broken) setView('liquid');
  if (e.key === '3') setView('ascii');
  if (e.key === '4') setView('vibes');
  if (e.key === '5') setView('tiles');
  if (e.key === 'n' && view === vibesView) $('#vNext').click();
  if (e.key === 'a' && view === tilesView) $('#pickAll').click();
  if (e.key === 'r' && view === tilesView) $('#redo').click();
  if (e.key === 'Escape') $('#help').close();
});

// loop
let curKey = null, since = 0, captured = false, fps = 60, last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  let peaks = [], rms = 0, bass = 0, high = 0;
  const live = audio.mode && !(audio.mode === 'file' && player.paused);
  if (audio.mode) ({ peaks, rms, bass, high } = audio.analyse(P.modes));
  feel = live ? { rms, bass, high, t: now / 1000 } : { rms: 0, bass: 0, high: 0, t: now / 1000 };
  if (live) beat.push(bass, now / 1000, dt, P.kickSens);
  else if (beat.n) beat.reset();
  drive += (Math.min(1.5, rms * P.gain) - drive) * 0.15;
  if (player.duration) {
    $('#progFill').style.width = (player.currentTime / player.duration) * 100 + '%';
    $('#tNow').textContent = mss(player.currentTime);
  }
  if (view === tilesView || making) { last = now; return requestAnimationFrame(frame); }
  view.update(peaks, dt);
  view.draw();

  // auto save when the pattern changes and settles
  const key = view.key();
  if (key !== curKey) { curKey = key; since = now; captured = false; }
  if (P.autoCap && key && !captured && drive > 0.05 && now - since > P.hold * 1000) {
    captured = true;
    const id = view.name + key;
    if (!(P.skipDup && seen.has(id))) { seen.add(id); capture(true); }
  }

  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  last = now;
  const hz = peaks[0] ? Math.round(peaks[0].hz) + ' hz' : '-';
  const bt = view === vibesView ? vibes.beat : beat;
  const kick = `${bt.pulse > 0.4 ? '●' : '○'} ${bt.bpm ? bt.bpm + ' bpm' : '- bpm'}`;
  $('#hud').textContent = `${audio.mode || 'idle'}  /  ${hz}  /  ${kick}  /  ${view.label()}  /  ${Math.round(fps)} fps`;
  requestAnimationFrame(frame);
}
// tiles
// song -> tiles in a grid, pick the ones you like, export them in a folder named after the song
let frames = null, tiles = [], lastClick = -1, gen = 0, dirParent = null, song = null;
const SOUND = ['gain', 'modes', 'morph', 'base', 'family', 'tileHold', 'skipDup'];
const SANDPHYS = ['grains', 'shake', 'pull', 'body'];
const TH = 300; // thumbnail px
const styleOf = (t) => t.style || P;
const status = (txt) => ($('#tileStatus').textContent = txt);
const sleep = () => new Promise((r) => setTimeout(r));

async function scan(file) {
  frames = null;
  song = null;
  showDest();
  tiles = [];
  $('#grid').innerHTML = '';
  const g = ++gen;
  status('reading ' + file.name + ' ...');
  let res;
  try {
    res = await readSong(file, (p) => g === gen && status(`reading ${file.name}  ${Math.round(p * 100)}%`));
  } catch (e) { return status('could not read that file: ' + e.message); }
  if (g !== gen) return;
  frames = res.frames;
  song = res.song;
  retile();
}

// sound settings changed (or new song): find tiles again, keep picks + styles that land at the same time
function retile() {
  if (!frames) return;
  refind = false;
  const old = tiles;
  tiles = findTiles(frames, P);
  for (const t of tiles) {
    const o = old.find((o) => Math.abs(o.t - t.t) < 0.3 && o.sig === t.sig);
    if (o) Object.assign(t, { on: o.on, style: o.style, sand: o.sand, sandKey: o.sandKey });
  }
  build();
  dirty.clear();
  paint(tiles);
}

function build() {
  const grid = $('#grid');
  grid.innerHTML = '';
  tiles.forEach((t, i) => {
    const fig = (t.el = document.createElement('figure'));
    fig.className = 'tile busy' + (t.on ? ' on' : '');
    fig.innerHTML = `<canvas width="${TH}" height="${TH}"></canvas><span class="tick"></span><button class="play" title="play from here">▶</button>${t.style ? '<span class="own">styled</span>' : ''}<figcaption><span>${mmss(t.t)}</span><span></span></figcaption>`;
    fig.onclick = (e) => {
      if (e.shiftKey && lastClick >= 0) {
        const [a, b] = [Math.min(lastClick, i), Math.max(lastClick, i)];
        for (let k = a; k <= b; k++) setOn(tiles[k], true);
      } else setOn(t, !t.on);
      lastClick = i;
      counts();
    };
    fig.querySelector('.play').onclick = async (e) => {
      e.stopPropagation();
      player.currentTime = Math.max(0, t.t - 0.5);
      await audio.useFile();
      setSourceUI();
      player.play();
    };
    grid.append(fig);
  });
  counts();
}

const setOn = (t, on) => { t.on = on; t.el.classList.toggle('on', on); };
function counts() {
  const n = tiles.filter((t) => t.on).length;
  $('#tileCount').textContent = tiles.length ? `${tiles.length} found` : '';
  $('#pickCount').textContent = n ? `${n} picked` : '';
  if (frames && !dirty.size) status(`${songName}  /  ${tiles.length} tiles  /  ${n} picked`);
}

// redraw thumbnails one by one in the background so the page stays smooth
const dirty = new Set();
let painting = false;
async function paint(list) {
  for (const t of list) { dirty.add(t); t.el?.classList.add('busy'); }
  if (painting) return;
  painting = true;
  while (dirty.size) {
    const t = dirty.values().next().value;
    dirty.delete(t);
    if (!t.el?.isConnected) continue;
    const st = styleOf(t);
    t.el.querySelector('canvas').getContext('2d').drawImage(drawTile(t, st, TH), 0, 0, TH, TH);
    t.el.classList.toggle('busy', dirty.has(t));
    t.el.querySelector('figcaption span:last-child').textContent = tileTag(t, st);
    if (dirty.size) status(`updating tiles, ${dirty.size} to go ...`);
    await sleep();
  }
  painting = false;
  counts();
}

// panel changed: re-find tiles for sound stuff, otherwise just redraw the ones following the panel
let soon = null, stale = false, refind = false;
function changed(key) {
  if (key === 'treat' || key === 'asciiFrom') showPanel();
  if (!frames) return;
  if (SOUND.includes(key)) refind = true;
  if (view !== tilesView) return (stale = true); // tweaked on another tab, catch up when you come back
  clearTimeout(soon);
  soon = setTimeout(() => {
    if (refind) return retile();
    if (['transparent', 'dest', 'format', 'pngSize'].includes(key)) return;
    paint(tiles.filter((t) => !t.style));
  }, 120);
}

pick('#treat', 'treat', () => useLook(P.treat));
pick('#dest', 'dest', showDest);
pick('#format', 'format');
pick('#pngSize', 'pngSize');
if (!liquidOk()) $('#treat [value=liquid]').disabled = true;
if (!window.showDirectoryPicker) { $('#dest').value = P.dest = 'zip'; $('#dest [value=folder]').disabled = true; }

$('#redo').onclick = () => { if (frames) { stale = false; retile(); } };
$('#pickAll').onclick = () => { tiles.forEach((t) => setOn(t, true)); counts(); };
$('#pickNone').onclick = () => { tiles.forEach((t) => setOn(t, false)); counts(); };
$('#pickFlip').onclick = () => { tiles.forEach((t) => setOn(t, !t.on)); counts(); };
const picked = () => tiles.filter((t) => t.on);
$('#stylePicked').onclick = () => {
  const p = picked();
  if (!p.length) return status('pick some tiles first');
  for (const t of p) t.style = { ...P };
  build();
  paint(p);
};
$('#resetPicked').onclick = () => {
  const p = picked().filter((t) => t.style);
  for (const t of p) t.style = null;
  build();
  paint(p);
};

function showDest() {
  const folder = P.dest === 'folder';
  $('#changeDir').hidden = !folder || !dirParent;
  $('#destName').textContent = folder ? (dirParent ? `→ ${dirParent.name}/${songName}/` : 'you pick where, once') : `→ downloads/${songName}.zip`;
}
recall('dir').then((d) => { dirParent = d; showDest(); });
$('#changeDir').onclick = async () => {
  try { dirParent = await window.showDirectoryPicker({ mode: 'readwrite' }); remember('dir', dirParent); } catch {}
  showDest();
};

async function folderOk() {
  if (!dirParent) {
    dirParent = await window.showDirectoryPicker({ mode: 'readwrite' });
    remember('dir', dirParent);
  }
  const opt = { mode: 'readwrite' };
  if ((await dirParent.queryPermission(opt)) !== 'granted' && (await dirParent.requestPermission(opt)) !== 'granted') {
    dirParent = null;
    throw new Error('no access to that folder');
  }
  return dirParent.getDirectoryHandle(songName, { create: true });
}

$('#exportPicked').onclick = async () => {
  const p = picked();
  if (!p.length) return status('pick some tiles first');
  const btn = $('#exportPicked');
  let out = null;
  try {
    if (P.dest === 'folder') out = await folderOk();
  } catch (e) { showDest(); return status(e.name === 'AbortError' ? 'export cancelled' : e.message); }
  showDest();
  btn.disabled = true;
  const files = [];
  const wantSvg = ['svg', 'both', 'all'].includes(P.format), wantPng = ['png', 'both', 'all'].includes(P.format);
  const wantTxt = ['txt', 'all'].includes(P.format);
  for (let i = 0; i < p.length; i++) {
    btn.textContent = `exporting ${i + 1}/${p.length}`;
    const t = p[i];
    const st = { ...styleOf(t), transparent: P.transparent };
    const base = `${String(tiles.indexOf(t) + 1).padStart(3, '0')}_${mmss(t.t)}_${st.treat}_${tileTag(t, st)}`;
    if (wantSvg) files.push({ name: base + '.svg', data: tileSVG(t, st) });
    if (wantTxt && st.treat === 'ascii') files.push({ name: base + '.txt', data: tileText(t, st) });
    if (wantPng) files.push({ name: base + '.png', data: await new Promise((r) => drawTile(t, st, +P.pngSize, st.transparent).toBlob(r, 'image/png')) });
    if (out) {
      for (const f of files.splice(0)) {
        const w = await (await out.getFileHandle(f.name, { create: true })).createWritable();
        await w.write(f.data);
        await w.close();
      }
    }
    await sleep();
  }
  if (!out) download(songName + '.zip', await zip(files.map((f) => ({ ...f, name: `${songName}/${f.name}` }))));
  btn.textContent = 'export picked';
  btn.disabled = false;
  status(`saved ${p.length} tiles to ${out ? dirParent.name + '/' + songName : 'downloads/' + songName + '.zip'}`);
};

// video
let making = null;
const vStatus = (t) => ($('#vStatus').textContent = t);
const toSec = (s, dflt) => {
  s = (s || '').trim();
  if (!s) return dflt;
  const p = s.split(':').map(Number);
  const v = p.length > 1 ? p[0] * 60 + p[1] : p[0];
  return Number.isFinite(v) ? v : dflt;
};
const SHAPES = { square: [1, 1], story: [9, 16], wide: [16, 9] };
if (!videoOk()) { $('#vGo').disabled = true; vStatus('this browser cant make video, try chrome'); }

$('#vGo').onclick = async () => {
  if (!song) return vStatus(songName === 'live' || songName === 'mic' || songName === 'tone' ? 'load a song first' : 'still reading the song, one sec');
  const look = view.name;
  const base = +$('#vSize').value, [a, b] = SHAPES[$('#vShape').value];
  const width = a >= b ? Math.round((base * a) / b / 2) * 2 : base;
  const height = b > a ? Math.round((base * b) / a / 2) * 2 : base;
  const fps = +$('#vFps').value;
  const from = toSec($('#vFrom').value, 0), to = toSec($('#vTo').value, song.duration);
  if (to - from < 0.5) return vStatus('from has to be before to');
  const name = `${songName}_${look}_${width}x${height}.mp4`;

  // chrome: pick where it goes first, then it writes straight in there (no giant file in memory)
  let out = null;
  if (window.showSaveFilePicker) {
    try {
      const fh = await window.showSaveFilePicker({ suggestedName: name, startIn: dirParent || 'videos', types: [{ description: 'video', accept: { 'video/mp4': ['.mp4'] } }] });
      out = await fh.createWritable();
    } catch (e) { if (e.name === 'AbortError') return vStatus('cancelled'); }
  }

  making = new AbortController();
  $('#vGo').hidden = true;
  $('#vStop').hidden = false;
  vStatus('starting ...');
  const mins = (s) => (s > 60 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`);
  try {
    const res = await makeVideo({
      song, P: { ...P }, look, width, height, fps, from, to, out, signal: making.signal,
      onProgress: (p, left) => {
        vStatus(`making ${look} video  ${Math.round(p * 100)}%  ~${mins(left)} left`);
        $('#videoBtn').textContent = `video ${Math.round(p * 100)}%`;
      },
    });
    if (!res) vStatus('cancelled');
    else {
      if (res instanceof Blob) download(name, res);
      vStatus(`done: ${name}`);
    }
  } catch (e) {
    console.error(e);
    vStatus('video failed: ' + e.message);
  }
  making = null;
  $('#videoBtn').textContent = 'make video';
  $('#vGo').hidden = false;
  $('#vStop').hidden = true;
};
$('#vStop').onclick = () => making?.abort();

// video + saving popups, opened from the buttons under the canvas
for (const [btn, pop] of [['#videoBtn', '#videoPop'], ['#savesBtn', '#savesPop']]) {
  const d = $(pop);
  $(btn).onclick = () => d.showModal();
  d.querySelector('.x').onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d) d.close(); }; // click outside to close
}

const help = $('#help');
$('#helpBtn').onclick = () => help.showModal();
help.onclick = (e) => { if (e.target === help) help.close(); }; // click outside to close
for (const h of document.querySelectorAll('#panel h2[data-help], .pop h2[data-help]')) {
  const b = document.createElement('button');
  b.className = 'ask';
  b.textContent = '✱';
  b.title = 'what does this do';
  b.onclick = () => { help.showModal(); $('#help-' + h.dataset.help)?.scrollIntoView({ block: 'start' }); };
  h.append(b);
}

setView('sand');
showDest();
requestAnimationFrame(frame);
