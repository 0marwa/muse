import { AudioEngine } from './audio.js';
import { Sand, ModeMixer } from './sand.js';
import { renderTo, toSVG, toCanvas } from './render.js';

const $ = (s) => document.querySelector(s);

const P = {
  grains: 40000, size: 2.2, shake: 0.012, pull: 0.0012, body: 0.12, clean: 0,
  base: 18, modes: 3, gain: 6, morph: 0.12, family: 'auto',
  fg: '#d9c7a3', bg: '#0e0d0c', transparent: false,
  autoCap: false, hold: 1.2, skipDup: true,
};

const PALETTES = {
  sand: ['#d9c7a3', '#0e0d0c'],
  ink: ['#1a1917', '#f1ece2'],
  salt: ['#f4f2ea', '#1c2a47'],
  rust: ['#c4562a', '#efe6d6'],
  mono: ['#ffffff', '#000000'],
};

const player = $('#player');
const audio = new AudioEngine(player);
const sand = new Sand(P.grains);
const mixer = new ModeMixer();
let frozen = false, drive = 0, songName = 'live';

// controls
function slider(parent, key, label, min, max, step, fmt = (v) => v) {
  const w = document.createElement('div');
  w.className = 'slider';
  w.innerHTML = `<label>${label}<span></span></label><input type="range" min="${min}" max="${max}" step="${step}" value="${P[key]}">`;
  const span = w.querySelector('span'), inp = w.querySelector('input');
  span.textContent = fmt(P[key]);
  inp.oninput = () => {
    P[key] = +inp.value;
    span.textContent = fmt(P[key]);
    if (key === 'grains') sand.resize(P.grains);
  };
  parent.append(w);
}
const pct = (v) => Math.round(v * 100) + '%';

slider($('#sandCtl'), 'grains', 'grains', 5000, 150000, 1000, (v) => (v / 1000).toFixed(0) + 'k');
slider($('#sandCtl'), 'size', 'grain size', 0.6, 6, 0.1);
slider($('#sandCtl'), 'shake', 'shake', 0.002, 0.04, 0.001);
slider($('#sandCtl'), 'pull', 'settle pull', 0, 0.006, 0.0001);
slider($('#sandCtl'), 'body', 'line thickness', 0, 0.6, 0.01);
slider($('#sandCtl'), 'clean', 'clean strays', 0, 1, 0.01, pct);
slider($('#soundCtl'), 'base', 'plate tension', 5, 60, 0.5, (v) => v + ' hz');
slider($('#soundCtl'), 'modes', 'notes blended', 1, 6, 1);
slider($('#soundCtl'), 'gain', 'sensitivity', 1, 20, 0.5);
slider($('#soundCtl'), 'morph', 'morph speed', 0.01, 0.5, 0.01);
slider($('#capCtl'), 'hold', 'capture after', 0.3, 4, 0.1, (v) => v + ' s');

$('#family').onchange = (e) => { P.family = e.target.value; mixer.clear(); };
$('#scatter').onclick = () => sand.scatter();
$('#freeze').onclick = (e) => { frozen = !frozen; e.target.classList.toggle('on', frozen); };

for (const [name, [fg, bg]] of Object.entries(PALETTES)) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.title = name;
  b.style.background = `linear-gradient(135deg, ${bg} 50%, ${fg} 50%)`;
  b.onclick = () => { P.fg = $('#fg').value = fg; P.bg = $('#bg').value = bg; };
  $('#swatches').append(b);
}
$('#fg').oninput = (e) => (P.fg = e.target.value);
$('#bg').oninput = (e) => (P.bg = e.target.value);
for (const k of ['autoCap', 'skipDup', 'transparent']) {
  const el = $('#' + k);
  el.checked = P[k];
  el.onchange = () => (P[k] = el.checked);
}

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
  await audio.useFile();
  setSourceUI();
  player.play();
}
$('#file').onchange = (e) => loadFile(e.target.files[0]);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); });
player.onplay = async () => { if (audio.mode !== 'file') { await audio.useFile(); setSourceUI(); } };

$('#mic').onclick = async () => {
  if (audio.mode === 'mic') audio.stop();
  else { try { songName = 'mic'; await audio.useMic(); } catch (e) { alert('mic blocked: ' + e.message); } }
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

// canvas
const cv = $('#cv'), ctx = cv.getContext('2d');
let S = 0, img, buf;
function fit() {
  const st = $('#stage');
  const css = Math.floor(Math.min(st.clientWidth, st.clientHeight) - 48);
  cv.style.width = cv.style.height = css + 'px';
  S = Math.min(2048, Math.round(css * devicePixelRatio));
  cv.width = cv.height = S;
  img = ctx.createImageData(S, S);
  buf = new Uint32Array(img.data.buffer);
}
addEventListener('resize', fit);
fit();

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
  const dom = mixer.dominant();
  const tag = dom ? dom.key : 'x';
  const safe = tag.replace('+', 'p').replace(/-$/, 'm');
  const name = `muse_${songName}_${mmss(clock())}_${safe}.svg`;
  const { svg, kept } = toSVG(sand, P);
  const cap = { name, svg };
  caps.push(cap);

  const fig = document.createElement('figure');
  const thumb = toCanvas(sand, P, 240);
  fig.innerHTML = `<img src="${thumb.toDataURL()}"><figcaption>${mmss(clock())}  ${tag}<br>${(kept / 1000).toFixed(1)}k grains</figcaption><button title="remove">×</button>`;
  fig.querySelector('img').onclick = () => download(name, svg, 'image/svg+xml');
  fig.querySelector('button').onclick = () => { caps.splice(caps.indexOf(cap), 1); fig.remove(); count(); };
  $('#gallery').prepend(fig);
  count();
  if (!auto || dir) writeOut(name, svg, 'image/svg+xml');
}
const count = () => ($('#capCount').textContent = caps.length ? `${caps.length} saved` : '');

$('#snapSvg').onclick = () => capture(false);
$('#snapPng').onclick = () => {
  const name = `muse_${songName}_${mmss(clock())}_4k.png`;
  toCanvas(sand, P, 4096, P.transparent).toBlob((b) => writeOut(name, b, 'image/png'), 'image/png');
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
  if (e.key === 's') capture(false);
  if (e.key === 'f') $('#freeze').click();
});

// loop
let curKey = null, since = 0, captured = false, fps = 60, last = performance.now();
function frame(now) {
  let peaks = [], rms = 0;
  if (audio.mode) ({ peaks, rms } = audio.analyse(P.modes));
  drive += (Math.min(1.5, rms * P.gain) - drive) * 0.15;
  mixer.update(peaks, P);
  const modes = mixer.active(P.modes);
  if (!frozen) sand.step(modes, drive, P);
  renderTo(buf, S, sand, P);
  ctx.putImageData(img, 0, 0);

  // auto save when the pattern changes and settles
  const dom = mixer.dominant();
  const key = dom ? dom.key : null;
  if (key !== curKey) { curKey = key; since = now; captured = false; }
  if (P.autoCap && key && !captured && drive > 0.05 && now - since > P.hold * 1000) {
    captured = true;
    if (!(P.skipDup && seen.has(key))) { seen.add(key); capture(true); }
  }

  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  last = now;
  const hz = peaks[0] ? Math.round(peaks[0].hz) + ' hz' : '—';
  $('#hud').textContent = `${audio.mode || 'idle'}  /  ${hz}  /  ${modes.map((m) => m.key).join(' ') || 'no mode'}  /  ${Math.round(fps)} fps`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
