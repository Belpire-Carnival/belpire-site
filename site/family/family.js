// Belpire's Christmas Hub: snow, the countdown to the vacation and the Secret Santa wheel. The server makes the draw; this
// page only asks for one person's line of it and spins the wheel onto that name.
import { wheelFor, landingAngle } from './wheel-core.js';
import { setupMusic } from './music.js';

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window: carry on without it */ } }
};

// ---------------------------------------------------------------- snow (six designs, each spinning as it falls)
const SVG = 'http://www.w3.org/2000/svg';
const flake = (design) => {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); // the symbol fills it
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#flake-${design}`);
  svg.append(use);
  return svg;
};
if (!reduced) {
  const snow = $('snow');
  const flakes = innerWidth < 600 ? 26 : 48;
  for (let i = 0; i < flakes; i++) {
    const f = document.createElement('span');
    const near = Math.random() < 0.25; // a few big, close flakes; most small and far
    f.style.setProperty('--x', `${Math.random() * 100}vw`);
    f.style.setProperty('--s', `${near ? 22 + Math.random() * 16 : 9 + Math.random() * 10}px`);
    f.style.setProperty('--o', (near ? 0.75 + Math.random() * 0.25 : 0.4 + Math.random() * 0.4).toFixed(2));
    f.style.setProperty('--t', `${near ? 9 + Math.random() * 5 : 13 + Math.random() * 10}s`);
    f.style.setProperty('--d', `${-Math.random() * 22}s`);
    f.style.setProperty('--drift', `${(Math.random() - 0.5) * 18}vw`);
    f.style.setProperty('--spin', `${(Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 360)}deg`);
    f.append(flake('abcdef'[i % 6]));
    snow.append(f);
  }
}

// ---------------------------------------------------------------- the first-visit intro
const intro = $('intro');
if (document.documentElement.classList.contains('intro-on')) {
  // a burst of flakes for the moment the doors open
  const burst = intro.querySelector('.intro-burst');
  for (let i = 0; i < 26; i++) {
    const f = document.createElement('span');
    const a = (i / 26) * Math.PI * 2 + Math.random() * 0.3;
    const d = 30 + Math.random() * 30;
    f.style.setProperty('--bx', `${Math.cos(a) * d}vmax`);
    f.style.setProperty('--by', `${Math.sin(a) * d}vmax`);
    f.style.setProperty('--s', `${14 + Math.random() * 22}px`);
    f.style.setProperty('--spin', `${(Math.random() - 0.5) * 720}deg`);
    f.append(flake('abcdef'[i % 6]));
    burst.append(f);
  }
  const skip = $('intro-skip');
  const open = $('intro-open');
  skip.tabIndex = 0;
  open.tabIndex = 0;
  open.focus({ preventScroll: true });
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    document.documentElement.classList.remove('intro-on');
    intro.remove();
  };
  // The gift waits to be opened: that tap is what lets the music start (music.js listens for the first tap).
  open.addEventListener('click', () => {
    intro.classList.add('play');
    setTimeout(finish, 7900);
  }, { once: true });
  skip.addEventListener('click', finish);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(); });
}

// ---------------------------------------------------------------- countdown to the Christmas vacation
// Counts down to December 20, when everyone arrives (the visitor's own midnight); the next year's after it ends.
const VACATION = { month: 11, day: 20, lastDay: 23 };
function tick() {
  const now = new Date();
  const over = now.getMonth() === 11 && now.getDate() > VACATION.lastDay;
  const left = new Date(now.getFullYear() + (over ? 1 : 0), VACATION.month, VACATION.day) - now;
  if (left <= 0) {
    $('countdown').hidden = true;
    $('cd-label').textContent = '🎄 The Annual Christmas Vacation is here! 🎄';
    return;
  }
  const s = Math.floor(left / 1000);
  $('cd-d').textContent = Math.floor(s / 86400);
  $('cd-h').textContent = String(Math.floor(s / 3600) % 24).padStart(2, '0');
  $('cd-m').textContent = String(Math.floor(s / 60) % 60).padStart(2, '0');
  $('cd-s').textContent = String(s % 60).padStart(2, '0');
}
tick();
setInterval(tick, 1000);

// ---------------------------------------------------------------- the wheel
const SPIN_MS = 6500;
const COLORS = [['#c8102e', '#ffffff'], ['#14532f', '#ffffff'], ['#fdf8ee', '#1b1410']];
const wheel = $('wheel');
let rot = 0;

function drawWheel(names) {
  const g = wheel.getContext('2d');
  const size = wheel.width;
  const r = size / 2;
  const slice = (Math.PI * 2) / names.length;
  g.clearRect(0, 0, size, size);
  names.forEach((name, i) => {
    // three colours in turn; the last slice takes gold if it would otherwise match the first
    const [fill, ink] = i === names.length - 1 && i % COLORS.length === 0 ? ['#f4c95d', '#1b1410'] : COLORS[i % COLORS.length];
    const a0 = -Math.PI / 2 + i * slice;
    g.beginPath();
    g.moveTo(r, r);
    g.arc(r, r, r, a0, a0 + slice);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = '#f4c95d';
    g.lineWidth = 3;
    g.stroke();
    g.save();
    g.translate(r, r);
    g.rotate(a0 + slice / 2);
    g.fillStyle = ink;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    let px = 34;
    do { g.font = `700 ${px}px Barlow, system-ui, sans-serif`; px -= 2; } while (g.measureText(name).width > r * 0.62 && px > 14);
    g.fillText(name, r - 22, 0);
    g.restore();
  });
}

const setRot = (angle, ms) => {
  wheel.style.setProperty('--spin-ms', `${ms}ms`);
  wheel.style.setProperty('--rot', `${angle}rad`);
  rot = angle;
};

// ---------------------------------------------------------------- Secret Santa
let state = { names: [], spun: [], codeNeeded: false };
let me = null;
let busy = false;
const mine = () => store.get('family.santa.mine', []).filter((n) => state.names.includes(n) && state.spun.includes(n));
function token() {
  let t = store.get('family.santa.token', null);
  if (typeof t !== 'string' || t.length !== 32) {
    t = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    store.set('family.santa.token', t);
  }
  return t;
}

const status = (text, err = false) => { $('status').textContent = text; $('status').classList.toggle('err', err); };
const show = (...ids) => ['step-who', 'step-code', 'step-wheel', 'reveal', 'step-again'].forEach((id) => { $(id).hidden = !ids.includes(id); });

async function api(path, body) {
  const res = await fetch(`/api/family/santa${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Something went wrong. Try again.');
  return data;
}

function renderNames() {
  const box = $('names');
  box.replaceChildren();
  const own = mine();
  for (const name of state.names) {
    const b = document.createElement('button');
    b.type = 'button';
    const spun = state.spun.includes(name);
    if (own.includes(name)) {
      b.textContent = `🎁 ${name}`;
      b.dataset.mine = '';
      b.setAttribute('aria-label', `${name}: you spun on this device. See your person again.`);
    } else if (spun) {
      b.textContent = `✓ ${name}`;
      b.dataset.spun = '';
      b.disabled = true;
      b.setAttribute('aria-label', `${name} has already spun`);
    } else b.textContent = name;
    b.addEventListener('click', () => pick(name));
    box.append(b);
  }
  const sel = $('admin-name');
  sel.replaceChildren(...state.names.map((n) => Object.assign(document.createElement('option'), { textContent: n })));
}

function home() {
  me = null;
  renderNames();
  show('step-who');
  const left = state.names.length - state.spun.length;
  status(left ? `${left} of ${state.names.length} still need to spin.` : 'Everyone has spun! 🎄 Happy shopping.');
}

function pick(name) {
  me = name;
  if (mine().includes(name)) {
    $('again-text').textContent = `${name}, you've already had your spin on this device.`;
    show('step-again');
    status('');
    return;
  }
  drawWheel(wheelFor(name, state.names));
  setRot(0, 0);
  $('wheel-h').textContent = `2. Spin, ${name}!`;
  $('spin').disabled = false;
  show('step-wheel', ...(state.codeNeeded ? ['step-code'] : []));
  if (state.codeNeeded) $('code').value = store.get('family.santa.code', '');
  status('');
  $('step-wheel').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
}

function reveal(recipient, first) {
  $('reveal-top').textContent = first ? 'Ho ho ho!' : 'Psst… a reminder';
  $('reveal-name').textContent = recipient;
  show('reveal');
  status('');
  $('reveal').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
}

async function ask() {
  const code = state.codeNeeded ? $('code').value.trim() : undefined;
  const out = await api('/spin', { name: me, token: token(), code });
  if (state.codeNeeded) store.set('family.santa.code', code);
  store.set('family.santa.mine', [...new Set([...store.get('family.santa.mine', []), me])]);
  if (!state.spun.includes(me)) state.spun.push(me);
  return out;
}

$('spin').addEventListener('click', async () => {
  if (busy || !me) return;
  busy = true;
  $('spin').disabled = true;
  $('back').disabled = true;
  status('The wheel is spinning…');
  try {
    const out = await ask(); // the server has already decided; the wheel just lands on it
    const names = wheelFor(me, state.names);
    const index = names.indexOf(out.recipient);
    const ms = reduced ? 0 : SPIN_MS;
    setRot(landingAngle(index, names.length, rot, 6, Math.random() - 0.5), ms);
    await new Promise((done) => setTimeout(done, ms + 350));
    reveal(out.recipient, out.first);
  } catch (e) {
    status(e.message, true);
    $('spin').disabled = false;
  }
  $('back').disabled = false;
  busy = false;
});

$('show').addEventListener('click', async () => {
  if (busy || !me) return;
  busy = true;
  try { const out = await ask(); reveal(out.recipient, false); } catch (e) { status(e.message, true); }
  busy = false;
});
$('hide').addEventListener('click', () => { $('reveal-name').textContent = ''; home(); });
$('back').addEventListener('click', home);
$('other').addEventListener('click', home);

// ---------------------------------------------------------------- organiser tools
let armed = false;
$('admin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const action = ev.submitter?.value || 'unlock';
  const say = (t, err = false) => { $('admin-status').textContent = t; $('admin-status').classList.toggle('err', err); };
  if (action === 'reset' && !armed) {
    armed = true;
    $('admin-reset').textContent = 'Really start over? Tap again';
    say('This throws away every spin and makes a brand new draw.', true);
    return;
  }
  try {
    const name = $('admin-name').value;
    await api(`/${action}`, { code: $('admin-code').value, name });
    say(action === 'reset' ? 'Done. Everyone can spin again.' : `${name} can spin again and will get the same person.`);
    if (action === 'reset') store.set('family.santa.mine', []);
    await load();
  } catch (e) { say(e.message, true); }
  armed = false;
  $('admin-reset').textContent = 'Start the whole draw over';
});

async function load() {
  try {
    state = await api('');
    home();
  } catch {
    status('The wheel could not be reached. Check your connection and reload.', true);
  }
}
load();

setupMusic($('music'));
