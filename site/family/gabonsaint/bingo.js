// Christmas Bingo page. The Worker deals every card and rolls every ball; this page only shows them.
// Players mark their own squares (dabs stay in this browser until they call BINGO). The game master pulls
// balls on their screen and says them out loud, then checks each BINGO claim.
import { NAMES } from '../wheel-core.js';
import { LETTERS, COLS, BY, PATTERNS, FREE, cellItem, complete, verifyClaim } from '../bingo-core.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#c62828', '#2e7d32', '#1565c0', '#a67c00', '#7b1fa2'];
const ballBg = (col) => `radial-gradient(circle at 35% 30%,#fff,${COLORS[col]} 35%,#000 140%)`;
const API = '/api/family/bingo';

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v);
  }
  for (const kid of kids) if (kid != null) e.append(kid);
  return e;
}
const clear = (e) => { while (e.firstChild) e.firstChild.remove(); return e; };
const store = {
  get(k, d = '') { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }
};
const session = {
  get(k) { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* ignore */ } }
};

async function api(path, payload) {
  const res = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok) { const e = new Error((data && data.message) || 'Something went wrong. Try again.'); e.status = res.status; e.code = data && data.error; throw e; }
  return data;
}

let toastTimer = 0;
function toast(text) {
  let e = document.querySelector('.toast');
  if (!e) { e = h('div', { class: 'toast', role: 'status' }); document.body.append(e); }
  e.textContent = text; e.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { e.hidden = true; }, 3000);
}

/* ---------- sound ---------- */
let muted = store.get('bingo.muted') === '1';
let speechOn = store.get('bingo.speak') === '1';
let ctxAudio = null;
function audio() {
  if (!ctxAudio) { try { ctxAudio = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* none */ } }
  if (ctxAudio && ctxAudio.state === 'suspended') ctxAudio.resume();
  return ctxAudio;
}
function tone(freq, dur = 0.12, type = 'sine', vol = 0.12, delay = 0) {
  if (muted) return;
  const a = audio(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
const jingle = () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.25, 'triangle', 0.14, i * 0.11));
const fanfare = () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.16, i * 0.12));
function speak(text) {
  if (!speechOn || !('speechSynthesis' in window)) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 0.95; speechSynthesis.speak(u); } catch { /* ignore */ }
}
function syncToggles() {
  $('muteBtn').textContent = muted ? '\u{1F515}' : '\u{1F3B5}';
  $('muteBtn').setAttribute('aria-label', muted ? 'Sound is off' : 'Sound is on');
  $('hMute').textContent = muted ? '\u{1F515} Sound off' : '\u{1F3B5} Sound on';
  $('hSpeak').textContent = `\u{1F50A} Read aloud: ${speechOn ? 'on' : 'off'}`;
}
function toggleMute() { muted = !muted; store.set('bingo.muted', muted ? '1' : '0'); syncToggles(); audio(); }
function toggleSpeak() { speechOn = !speechOn; store.set('bingo.speak', speechOn ? '1' : '0'); syncToggles(); if (speechOn) speak('Reading calls aloud'); }

/* ---------- confetti and the winner banner ---------- */
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function confetti(ms = 5000) {
  if (reduceMotion) return;
  const cv = $('confetti'), x = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const cols = ['#ff4d5a', '#ffd84a', '#4ad07a', '#5ab0ff', '#fff'];
  const bits = Array.from({ length: 140 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.6, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, s: 5 + Math.random() * 7, c: cols[Math.floor(Math.random() * 5)], r: Math.random() * 6 }));
  const end = performance.now() + ms;
  (function frame(t) {
    x.clearRect(0, 0, cv.width, cv.height);
    for (const p of bits) { p.x += p.vx; p.y += p.vy; p.r += 0.15; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.6); x.restore(); }
    if (t < end && !$('win').hidden) requestAnimationFrame(frame);
  })(performance.now());
}
function showWin(win, prize, me) {
  const mine = me && win.name === me;
  $('winh').textContent = mine ? 'You got BINGO!' : `${win.name} got BINGO!`;
  $('winp').textContent = `${PATTERNS[win.pattern].name} \u00b7 Round ${win.n}` + (mine ? ` \u00b7 ${prize}` : '');
  $('win').hidden = false; $('winok').focus(); fanfare(); confetti();
  speak(`Bingo! ${win.name} wins round ${win.n}`);
}
$('winok').addEventListener('click', () => { $('win').hidden = true; });

/* ---------- the ball machine (game master's screen) ---------- */
class Machine {
  constructor(cv) {
    this.cv = cv; this.x = cv.getContext('2d'); this.W = cv.width; this.R = this.W / 2 - 16; this.turb = 1; this.running = false;
    this.balls = Array.from({ length: 34 }, (_, i) => {
      const a = Math.random() * 6.283, r = Math.random() * this.R * 0.7;
      return { x: this.W / 2 + Math.cos(a) * r, y: this.W / 2 + Math.sin(a) * r, vx: (Math.random() - 0.5) * 200, vy: (Math.random() - 0.5) * 200, r: 15, c: i % 5 };
    });
  }
  start() {
    if (this.running) return; this.running = true; this.last = performance.now();
    const loop = (t) => { if (!this.running) return; const dt = Math.min(0.033, (t - this.last) / 1000); this.last = t; this.step(dt); this.draw(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }
  step(dt) {
    const B = this.balls, C = this.W / 2, R = this.R;
    for (const b of B) {
      b.vy += 380 * dt;
      if (this.turb) { b.vy -= 1100 * dt * Math.random() * this.turb; b.vx += (Math.random() - 0.5) * 2400 * dt * this.turb; }
      b.vx *= 0.995; b.vy *= 0.995;
      const sp = Math.hypot(b.vx, b.vy), max = this.turb ? 620 : 300;
      if (sp > max) { b.vx *= max / sp; b.vy *= max / sp; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      const dx = b.x - C, dy = b.y - C, d = Math.hypot(dx, dy);
      if (d > R - b.r) {
        const nx = dx / d, ny = dy / d; b.x = C + nx * (R - b.r); b.y = C + ny * (R - b.r);
        const dot = b.vx * nx + b.vy * ny; if (dot > 0) { b.vx -= 1.85 * dot * nx; b.vy -= 1.85 * dot * ny; }
      }
    }
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), m = a.r + b.r;
      if (d > 0 && d < m) {
        const nx = dx / d, ny = dy / d, o = (m - d) / 2; a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
        const p = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny; a.vx -= p * nx; a.vy -= p * ny; b.vx += p * nx; b.vy += p * ny;
      }
    }
  }
  draw() {
    const x = this.x, W = this.W, C = W / 2, R = this.R; x.clearRect(0, 0, W, W);
    x.fillStyle = '#7b1d1d'; x.beginPath(); x.moveTo(C - 70, W - 4); x.lineTo(C + 70, W - 4); x.lineTo(C + 50, W - 34); x.lineTo(C - 50, W - 34); x.closePath(); x.fill();
    x.fillStyle = '#c9a227'; x.fillRect(C - 56, W - 40, 112, 8);
    const g = x.createRadialGradient(C - R * 0.3, C - R * 0.35, R * 0.1, C, C, R); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(180,220,255,.12)');
    x.fillStyle = g; x.beginPath(); x.arc(C, C, R, 0, 6.283); x.fill();
    for (const b of this.balls) {
      const gr = x.createRadialGradient(b.x - 5, b.y - 5, 2, b.x, b.y, b.r); gr.addColorStop(0, '#fff'); gr.addColorStop(0.25, COLORS[b.c]); gr.addColorStop(1, '#000');
      x.fillStyle = gr; x.beginPath(); x.arc(b.x, b.y, b.r, 0, 6.283); x.fill();
      x.fillStyle = 'rgba(255,255,255,.92)'; x.font = '700 13px Georgia,serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(LETTERS[b.c], b.x, b.y + 1);
    }
    x.lineWidth = 7; x.strokeStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.arc(C, C, R, 0, 6.283); x.stroke();
    x.lineWidth = 3; x.strokeStyle = 'rgba(255,255,255,.55)'; x.beginPath(); x.arc(C - R * 0.2, C - R * 0.2, R * 0.78, 3.5, 4.5); x.stroke();
  }
}
let machine = null;
let drawChain = Promise.resolve();
// The spin (about 2.4 s), the ball dropping out, the flip that reveals the picture, then a short hold.
function playDraw(item) {
  drawChain = drawChain.then(() => new Promise((resolve) => {
    machine ??= new Machine($('mcv'));
    const ov = $('draw'), ball = $('ball'), mw = $('mwrap'), msg = $('drawmsg');
    ball.className = ''; mw.classList.remove('shrink');
    $('bfront').textContent = LETTERS[item.col]; $('bfront').style.background = ballBg(item.col);
    $('bem').textContent = item.emoji; $('bwd').textContent = item.word;
    msg.textContent = 'Mixing the balls\u2026'; ov.hidden = false; machine.turb = 1; machine.start();
    const tick = setInterval(() => tone(180 + Math.random() * 260, 0.05, 'square', 0.04), 95);
    setTimeout(() => {
      clearInterval(tick); machine.turb = 0; tone(300, 0.2, 'sine', 0.2); msg.textContent = 'Here it comes\u2026'; mw.classList.add('shrink');
      requestAnimationFrame(() => requestAnimationFrame(() => ball.classList.add('out')));
    }, 2400);
    setTimeout(() => {
      jingle(); ball.classList.remove('out'); void ball.offsetWidth; ball.classList.add('flip');
      msg.textContent = `${LETTERS[item.col]} \u2014 ${item.word}!`; speak(`${LETTERS[item.col]}. ${item.word}`);
    }, 3700);
    setTimeout(() => { ov.hidden = true; machine.stop(); resolve(); }, 6300);
  }));
  return drawChain;
}

/* ---------- tiles ---------- */
function tile(card, i, opts = {}) {
  const id = cellItem(card, i);
  const t = h(opts.button ? 'button' : 'div', { class: 'tile' + (opts.button ? '' : ' static') });
  if (opts.button) t.type = 'button';
  if (id === -1) {
    t.classList.add('free', 'dab');
    t.append(h('span', { class: 'em', text: '\u2B50' }), h('span', { class: 'wd', text: 'FREE' }));
  } else {
    const it = BY[id];
    t.append(h('span', { class: 'em', text: it.emoji }), h('span', { class: 'wd', text: it.word }));
    t.setAttribute('aria-label', it.word);
  }
  t.style.setProperty('--r', `${((i * 37) % 40) - 20}deg`);
  return t;
}
function letterHead(el) {
  clear(el);
  LETTERS.split('').forEach((l, i) => { const d = h('div', { text: l }); d.style.background = COLORS[i]; el.append(d); });
}

/* =====================================================
   LOBBY
   ===================================================== */
const view = (name) => { for (const k of ['lobby', 'player', 'host']) $(k).hidden = k !== name; syncToggles(); };
NAMES.forEach((n) => $('name').append(h('option', { value: n, text: n })));
$('name').value = store.get('bingo.name');
$('code').value = store.get('bingo.code');
const lobbyErr = (t) => { $('lobbyerr').textContent = t; };
$('hostToggle').addEventListener('click', () => {
  const open = $('hostBox').hidden; $('hostBox').hidden = !open;
  $('hostToggle').setAttribute('aria-expanded', String(open)); if (open) $('hostcode').focus();
});
const norm = (s) => s.trim();

/* =====================================================
   PLAYER
   ===================================================== */
const P = { name: '', code: '', card: null, dabs: new Set(), s: null, round: -1, lock: false, helper: store.get('bingo.helper') === '1', winSeen: -1, claimSeen: null, timer: 0 };
const dabKey = () => `bingo.dabs.${P.round}.${P.name}`;
function loadDabs() { try { P.dabs = new Set(JSON.parse(store.get(dabKey(), '[]'))); } catch { P.dabs = new Set(); } }
const saveDabs = () => store.set(dabKey(), JSON.stringify([...P.dabs]));
const pstatus = (t, bad) => { $('pstatus').textContent = t; $('pstatus').className = 'status' + (bad ? ' bad' : ''); };

$('joinForm').addEventListener('submit', async (ev) => {
  ev.preventDefault(); audio();
  const name = $('name').value, code = norm($('code').value);
  if (!name) return lobbyErr('Pick your name first.');
  lobbyErr(''); $('joinBtn').disabled = true;
  try {
    const r = await api('/join', { name, code });
    Object.assign(P, { name, code, card: r.card, s: r.state });
    store.set('bingo.name', name); store.set('bingo.code', code);
    P.round = r.state.round; loadDabs();
    $('pname').textContent = name; view('player'); letterHead($('phead'));
    renderPlayer(); pollPlayer(); P.winSeen = r.state.wins;
  } catch (e) { lobbyErr(e.message); } finally { $('joinBtn').disabled = false; }
});

async function pollPlayer() {
  clearTimeout(P.timer);
  try {
    const { state } = await api('/state', { name: P.name, code: P.code });
    const prev = P.s; P.s = state;
    if (state.round !== P.round) { P.round = state.round; P.lock = false; loadDabs(); if (prev && state.status === 'playing') toast(`Round ${state.round}: ${PATTERNS[state.pattern].name}`); }
    if (state.claim === 'fake' && P.claimSeen !== 'fake') { toast("The game master says that's not a real bingo yet. Keep playing!"); }
    P.claimSeen = state.claim; P.lock = state.claim === 'pending';
    if (state.win && state.wins > P.winSeen) { P.winSeen = state.wins; showWin(state.win, state.prize, P.name); }
    renderPlayer();
  } catch (e) { pstatus(e.status ? e.message : 'Reconnecting\u2026', true); }
  P.timer = setTimeout(pollPlayer, 1500);
}

function renderPlayer() {
  const s = P.s; if (!s) return;
  const g = clear($('pgrid')); g.classList.toggle('help', P.helper && s.showCalls);
  $('helpBtn').hidden = !s.showCalls; $('helpBtn').classList.toggle('on', P.helper);
  const called = new Set(s.called);
  for (let i = 0; i < 25; i++) {
    const t = tile(P.card, i, { button: true });
    if (i !== FREE) {
      if (called.has(cellItem(P.card, i))) t.classList.add('called');
      if (P.dabs.has(i)) { t.classList.add('dab'); t.setAttribute('aria-pressed', 'true'); } else t.setAttribute('aria-pressed', 'false');
      t.addEventListener('click', () => dab(i));
    } else t.disabled = true;
    g.append(t);
  }
  if (s.status === 'lobby') pstatus('Waiting for the game master to start\u2026');
  else if (s.status === 'playing') pstatus(P.lock ? 'Sent to the game master. Hold tight!' : 'Listen for the calls and dab your squares!');
  else pstatus('Waiting for the next round\u2026');
  const b = $('pbanner');
  if (s.round > 0) {
    b.hidden = false; $('pround').textContent = `Round ${s.round}: ${PATTERNS[s.pattern].name}`;
    $('pdesc').textContent = `Dab ${PATTERNS[s.pattern].desc}`;
    const mini = clear($('pmini')); const mark = new Set(s.pattern === 'line' ? PATTERNS.line.sets[2] : PATTERNS[s.pattern].sets[0]);
    for (let i = 0; i < 25; i++) mini.append(h('i', { class: mark.has(i) ? 'on' : '' }));
  } else b.hidden = true;
  const L = $('plast');
  if (s.showCalls && s.called.length) {
    L.hidden = false; const last = BY[s.called[s.called.length - 1]];
    const ball = $('plastball'); ball.textContent = LETTERS[last.col]; ball.style.background = ballBg(last.col);
    $('plastname').textContent = `${last.emoji}  ${last.word}`;
    const r = clear($('precent')); s.called.slice(-7, -1).reverse().forEach((id) => r.append(h('span', { text: BY[id].emoji, title: BY[id].word })));
  } else L.hidden = true;
  const mark = new Set([FREE, ...P.dabs]);
  $('bingoBtn').disabled = P.lock || !(s.status === 'playing' && s.round > 0 && complete(mark, s.pattern));
}
function dab(i) {
  audio();
  if (!P.s || P.s.status !== 'playing') return toast('Waiting for the next round\u2026');
  if (P.dabs.has(i)) P.dabs.delete(i); else { P.dabs.add(i); tone(520, 0.09, 'triangle', 0.18); tone(780, 0.1, 'triangle', 0.12, 0.05); }
  saveDabs(); renderPlayer();
}
$('bingoBtn').addEventListener('click', async () => {
  audio(); P.lock = true; renderPlayer();
  try { await api('/claim', { name: P.name, code: P.code, dabs: [...P.dabs] }); toast('Sent to the game master. Hold tight!'); }
  catch (e) { P.lock = false; toast(e.message); renderPlayer(); }
});
$('helpBtn').addEventListener('click', () => { P.helper = !P.helper; store.set('bingo.helper', P.helper ? '1' : '0'); renderPlayer(); });
$('muteBtn').addEventListener('click', toggleMute);
$('hMute').addEventListener('click', toggleMute);
$('hSpeak').addEventListener('click', toggleSpeak);

/* =====================================================
   GAME MASTER
   ===================================================== */
const G = { code: '', s: null, revealed: 0, drawing: false, auto: 0, autoLeft: 0, timer: 0, winSeen: -1 };
async function host(path, payload = {}) { return api(`/host/${path}`, { code: G.code, ...payload }); }

$('hostBtn').addEventListener('click', openHost);
$('hostcode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); openHost(); } });
async function openHost() {
  audio(); lobbyErr('');
  const code = norm($('hostcode').value);
  try { G.code = code; const s = await host('state'); session.set('bingo.host', code); G.s = s; G.revealed = s.called.length; G.winSeen = s.winners.length; view('host'); $('showCalls').checked = s.showCalls; renderHost(); pollHost(); }
  catch (e) { lobbyErr(e.message); }
}
async function pollHost() {
  clearTimeout(G.timer);
  try {
    const s = await host('state'); G.s = s;
    if (!G.drawing) G.revealed = s.called.length;
    if (s.winners.length > G.winSeen) { G.winSeen = s.winners.length; showWin(s.winners[s.winners.length - 1], s.prize, ''); }
    $('hstatus').textContent = 'The game is open. Everyone joins at this address with the family code.'; $('hstatus').className = 'status';
    renderHost(); showClaim();
  } catch (e) { $('hstatus').textContent = e.message; $('hstatus').className = 'status bad'; }
  G.timer = setTimeout(pollHost, 1500);
}
function renderHost() {
  const s = G.s; if (!s) return;
  const shown = s.called.slice(0, G.revealed);
  const last = shown.length ? BY[shown[shown.length - 1]] : null;
  if (last) {
    const call = clear($('hcall')); const ball = h('div', { class: 'chipball', text: LETTERS[last.col] }); ball.style.background = ballBg(last.col);
    call.append(ball, h('div', { class: 'em', text: last.emoji }), h('div', { class: 'nm', text: last.word }));
  }
  $('pullBtn').disabled = !(s.status === 'playing' && !G.drawing && s.called.length < 50 && $('claim').hidden);
  $('hcount').textContent = `${shown.length} / 50 called`;
  $('roundBtn').textContent = s.status === 'playing' ? 'Restart this round' : `Start round ${s.round + 1}`;
  $('roundBtn').classList.toggle('red', s.status === 'won');
  const board = clear($('board'));
  LETTERS.split('').forEach((l, i) => { const d = h('div', { class: 'h', text: l }); d.style.background = COLORS[i]; board.append(d); });
  const on = new Set(shown);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 5; c++) {
    const it = COLS[c][r];
    const cell = h('div', { class: 'c' + (on.has(c * 10 + r) ? ' on' : '') }, h('b', { text: it[1] }), h('span', { text: it[0] }));
    board.append(cell);
  }
  $('hpn').textContent = String(s.players.length);
  const pl = clear($('hplist')); s.players.forEach((n) => pl.append(h('span', { text: n })));
  const wl = clear($('hwins'));
  if (!s.winners.length) wl.append(h('div', { class: 'muted', text: 'No winners yet.' }));
  s.winners.forEach((w) => wl.append(h('div', { text: `Round ${w.n} \u00b7 ${PATTERNS[w.pattern].name}: ${w.name}` })));
}

async function pull() {
  const s = G.s; if (!s || G.drawing || s.status !== 'playing' || !$('claim').hidden) return;
  G.drawing = true; $('pullBtn').disabled = true;
  try {
    const r = await host('draw', { expect: s.called.length });
    s.called.push(r.id); G.revealed = s.called.length - 1; renderHost();
    await playDraw(BY[r.id]);
  } catch (e) { toast(e.message); }
  G.drawing = false; if (G.s) G.revealed = G.s.called.length; renderHost();
}
$('pullBtn').addEventListener('click', () => { audio(); pull(); });
setInterval(() => { if (G.auto && !G.drawing && G.s && G.s.status === 'playing' && $('claim').hidden && --G.autoLeft <= 0) { G.autoLeft = G.auto; pull(); } }, 1000);
$('auto').addEventListener('change', () => { G.auto = Number($('auto').value); G.autoLeft = G.auto; });
$('showCalls').addEventListener('change', async () => { try { G.s = await host('calls', { on: $('showCalls').checked }); renderHost(); } catch (e) { toast(e.message); } });
$('roundBtn').addEventListener('click', async () => {
  if (G.s.status === 'playing' && !window.confirm('Restart the round? The balls reset and everyone starts over.')) return;
  try { G.s = await host('round', { pattern: $('pattern').value }); G.revealed = 0; G.autoLeft = G.auto; clear($('hcall')).append(h('div', { class: 'em', text: '\u{1F381}' }), h('div', { class: 'nm', text: `Round ${G.s.round}: pull the first ball!` })); renderHost(); }
  catch (e) { toast(e.message); }
});
$('resetBtn').addEventListener('click', async () => {
  if (!window.confirm('Reset everything? All cards, rounds and winners will be erased.')) return;
  try { await host('reset'); G.s = await host('state'); G.revealed = 0; G.winSeen = 0; clear($('hcall')).append(h('div', { class: 'em', text: '\u{1F381}' }), h('div', { class: 'nm', text: 'Ready when you are' })); renderHost(); }
  catch (e) { toast(e.message); }
});

/* ---- checking a claim ---- */
let openClaim = null;
let deciding = false;
function showClaim() {
  const s = G.s; if (!s || deciding) return;
  if (!s.claims.length) { if (openClaim) { openClaim = null; $('claim').hidden = true; } return; }
  const cl = s.claims.find((c) => c.id === openClaim) || s.claims[0];
  if (openClaim === cl.id && !$('claim').hidden) { $('clq').textContent = s.claims.length > 1 ? `${s.claims.length - 1} more claim(s) waiting.` : ''; return; }
  openClaim = cl.id;
  const called = s.called.slice(0, G.revealed);
  const v = verifyClaim(cl.card, cl.dabs, called, s.pattern);
  $('clh').textContent = `BINGO claim from ${cl.name}`;
  const pname = PATTERNS[s.pattern].name;
  $('clv').textContent = v.real ? `\u2705 Looks REAL: the ${pname} pattern is dabbed and every one of those squares was called.`
    : v.done ? `\u274C Looks FAKE: they finished the pattern, but ${v.notCalled.length} dabbed square(s) were never called.`
      : `\u274C Looks FAKE: the ${pname} pattern is not complete.`;
  $('clv').className = 'verdict ' + (v.real ? 'ok' : 'no');
  letterHead($('clhead'));
  const grid = clear($('clgrid'));
  for (let i = 0; i < 25; i++) {
    const t = tile(cl.card, i);
    if (i !== FREE && v.dab.has(i)) { t.classList.add('dab'); const ok = v.wasCalled(i); t.append(h('span', { class: 'badge ' + (ok ? 'y' : 'n'), text: ok ? '\u2713' : '\u2717' })); }
    grid.append(t);
  }
  $('clq').textContent = s.claims.length > 1 ? `${s.claims.length - 1} more claim(s) waiting.` : '';
  $('claim').hidden = false; $('clReal').focus();
}
async function verdict(real) {
  if (openClaim == null) return;
  const id = openClaim; $('claim').hidden = true; openClaim = null; deciding = true;
  try { G.s = await host('verdict', { claim: id, real }); renderHost(); }
  catch (e) { toast(e.message); }
  deciding = false; showClaim();
}
$('clReal').addEventListener('click', () => verdict(true));
$('clFake').addEventListener('click', () => verdict(false));

/* ---- start-up ---- */
syncToggles();
const savedHost = session.get('bingo.host');
if (savedHost) { $('hostcode').value = savedHost; }
