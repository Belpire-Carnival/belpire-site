// The Christmas Workshop's music box: "Carol of the Bells" (Mykola Leontovych's 1914 melody, public domain)
// played by Web Audio, so there is no recording to host. Browsers only allow sound after the visitor touches
// the page, so it starts on the first tap or key press (on a first visit, the tap that opens the intro's gift) and loops; the Music button turns it off and on, and
// that choice is remembered in this browser.

const KEY = 'family.music.off';
const BPM = 172; // quarter notes per minute
const Q = 60 / BPM;
const store = {
  get() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } },
  set(off) { try { localStorage.setItem(KEY, off ? '1' : '0'); } catch { /* fine */ } }
};

// Note names → frequency (A4 = 440).
const SEMI = { C: -9, 'C#': -8, Db: -8, D: -7, Eb: -6, E: -5, F: -4, 'F#': -3, G: -2, Ab: -1, A: 0, Bb: 1, B: 2 };
const hz = (n) => { const m = /^([A-G][b#]?)(\d)$/.exec(n); return 440 * 2 ** ((SEMI[m[1]] + (Number(m[2]) - 4) * 12) / 12); };

// One bar of the famous four-note figure: quarter, eighth, eighth, quarter (3/4).
const figure = (a, b, c, d) => [[a, 1], [b, 0.5], [c, 0.5], [d, 1]];
const bars = (n, bar) => Array.from({ length: n }, () => bar).flat();
const MOTIF = figure('Bb4', 'A4', 'Bb4', 'G4');
const HIGH = figure('D5', 'C5', 'D5', 'Bb4');

// The tune as [note, beats] for the bell voice, and a bass line under it (null = rest).
export const MELODY = [
  ...bars(8, MOTIF),
  ...bars(8, HIGH),
  ['G5', 0.5], ['G5', 0.5], ['G5', 0.5], ['F5', 0.5], ['Eb5', 1],
  ['D5', 0.5], ['D5', 0.5], ['D5', 0.5], ['C5', 0.5], ['Bb4', 1],
  ['C5', 0.5], ['C5', 0.5], ['C5', 0.5], ['D5', 0.5], ['C5', 1],
  ['G4', 3],
  ['G5', 0.5], ['G5', 0.5], ['G5', 0.5], ['F5', 0.5], ['Eb5', 1],
  ['D5', 0.5], ['D5', 0.5], ['D5', 0.5], ['C5', 0.5], ['Bb4', 1],
  ['C5', 0.5], ['C5', 0.5], ['C5', 0.5], ['D5', 0.5], ['C5', 1],
  ['G4', 3],
  ...bars(4, MOTIF),
  ['G4', 3], [null, 3]
];
const BASS_STEPS = ['G3', 'G3', 'F3', 'F3', 'Eb3', 'Eb3', 'D3', 'D3'];
export const BASS = [
  ...BASS_STEPS.map((n) => [n, 3]),
  ...BASS_STEPS.map((n) => [n, 3]),
  ...['Eb3', 'Bb2', 'F3', 'G3', 'Eb3', 'Bb2', 'F3', 'G3'].map((n) => [n, 3]),
  ...['G3', 'F3', 'Eb3', 'D3'].map((n) => [n, 3]),
  ['G2', 3], [null, 3]
];
export const beats = (part) => part.reduce((t, [, b]) => t + b, 0);

let ctx = null;
let out = null;
let timer = null;
let on = false;
let loopStart = 0;
const queues = [];

function voice(freq, at, len, gain, bright) {
  // a music-box tine: a sine with a quieter octave and a bright strike, decaying away
  for (const [mult, level, type] of [[1, 1, 'sine'], [2, 0.28, 'sine'], [3.01, bright, 'triangle']]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq * mult;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain * level, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.6, len * 2.2));
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + Math.max(0.6, len * 2.2) + 0.05);
  }
}

function reverb() {
  const len = ctx.sampleRate * 2.2;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  }
  const conv = ctx.createConvolver();
  conv.buffer = buf;
  return conv;
}

// Schedules notes a little ahead of time so the tune never stutters, looping the whole piece.
function pump() {
  const ahead = ctx.currentTime + 0.6;
  const loopLen = beats(MELODY) * Q;
  for (const q of queues) {
    while (true) {
      const [note, b] = q.part[q.i];
      const at = loopStart + q.loops * loopLen + q.t * Q;
      if (at > ahead) break;
      if (note && at >= ctx.currentTime - 0.05) voice(hz(note), at, b * Q, q.gain, q.bright);
      q.t += b;
      q.i++;
      if (q.i === q.part.length) { q.i = 0; q.t = 0; q.loops++; }
    }
  }
}

function start() {
  if (on) return;
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (!out) {
    const master = ctx.createGain();
    master.gain.value = 0.16;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    const rv = reverb();
    out = ctx.createGain();
    out.connect(master);
    out.connect(rv).connect(wet).connect(master);
    master.connect(ctx.destination);
  }
  ctx.resume();
  queues.length = 0;
  loopStart = ctx.currentTime + 0.15;
  queues.push({ part: MELODY, i: 0, t: 0, loops: 0, gain: 0.55, bright: 0.12 });
  queues.push({ part: BASS, i: 0, t: 0, loops: 0, gain: 0.35, bright: 0.02 });
  timer = setInterval(pump, 120);
  pump();
  on = true;
}
function stop() {
  if (!on) return;
  clearInterval(timer);
  timer = null;
  ctx.suspend(); // cuts the notes already scheduled
  on = false;
}

export function setupMusic(button) {
  if (!button || !(window.AudioContext || window.webkitAudioContext)) { if (button) button.hidden = true; return; }
  let off = store.get();
  const show = () => {
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? '🔔 Music on' : off ? '🔕 Music off' : '🎵 Tap anywhere for music';
  };
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (on) { stop(); off = true; } else { start(); off = false; }
    store.set(off);
    show();
  });
  // the first touch anywhere on the page starts the music, unless this browser turned it off
  const first = (e) => {
    if (e.target === button) return;
    removeEventListener('pointerdown', first, true);
    removeEventListener('keydown', first, true);
    if (!off) { start(); show(); }
  };
  addEventListener('pointerdown', first, true);
  addEventListener('keydown', first, true);
  // a tap inside the Spotify player moves focus into its frame: hush the music box so the two don't clash
  addEventListener('blur', () => {
    setTimeout(() => { if (on && document.activeElement?.tagName === 'IFRAME') { stop(); show(); } }, 0);
  });
  show();
}
