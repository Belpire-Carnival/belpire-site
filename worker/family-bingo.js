// Christmas Bingo for the family (family.belpire.com/gabonsaint). The organiser is the game master: they pull
// each ball on their own screen and say it out loud, so players' phones do NOT learn what was called unless the
// organiser turns that on (for the little ones). Nobody is signed in:
//   - players pick their name from the family list and send the shared FAMILY_CODE (if that secret is set);
//   - the organiser sends FAMILY_ADMIN_CODE with every host call (without it the host calls answer 503);
//   - the Worker deals every card and rolls every ball with crypto randomness; the page only shows them.
// The organiser never sees who holds what. A card reaches them only when its player calls BINGO, so they can
// judge a real bingo from a fake one. Dabs live in the player's browser and travel only with a claim.
//
//   POST /api/family/bingo/join         { name, code? }                → { card, state }
//   POST /api/family/bingo/state        { name, code? }                → state (the page polls this)
//   POST /api/family/bingo/claim        { name, code?, dabs }          → { ok }
//   POST /api/family/bingo/host/state   { code }                       → everything the game master needs
//   POST /api/family/bingo/host/round   { code, pattern }              start the next round (balls reset)
//   POST /api/family/bingo/host/draw    { code, expect }               roll the next ball → { id }
//   POST /api/family/bingo/host/calls   { code, on }                   show calls on phones, or not
//   POST /api/family/bingo/host/verdict { code, claim, real }          real → winner, fake → keep playing
//   POST /api/family/bingo/host/reset   { code }                       wipes the game

import { NAMES, randomIndex } from '../site/family/wheel-core.js';
import { ITEMS, PATTERNS, genCard, validCard } from '../site/family/bingo-core.js';
import { isFamilyHost } from './family.js';

const EVENT = 'bingo-christmas-2026';
export const PRIZE = 'See Brandon for your prize!';
// The organiser's screen needs a few seconds to spin the machine; a phone that is allowed to see calls waits too.
export const REVEAL_MS = 4000;
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status, error, message) => json({ error, message }, status);
export const clock = { now: () => Date.now(), next32: () => crypto.getRandomValues(new Uint32Array(1))[0] };

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

let ready = null;
async function tables(db) {
  ready ??= db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS family_bingo (event TEXT PRIMARY KEY, state TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS family_bingo_cards (event TEXT NOT NULL, name TEXT NOT NULL, card TEXT NOT NULL, PRIMARY KEY (event, name))'),
    db.prepare('CREATE TABLE IF NOT EXISTS family_bingo_claims (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, round INTEGER NOT NULL, name TEXT NOT NULL, dabs TEXT NOT NULL, status TEXT NOT NULL, made_at INTEGER NOT NULL)')
  ]).catch((e) => { ready = null; throw e; });
  return ready;
}
export const resetFamilyBingoForTests = () => { ready = null; };

const blank = () => ({ status: 'lobby', round: 0, pattern: 'line', called: [], drawnAt: 0, showCalls: false, winners: [] });
async function loadState(db) {
  const row = await db.prepare('SELECT state FROM family_bingo WHERE event = ?').bind(EVENT).first();
  return row ? { ...blank(), ...JSON.parse(row.state) } : blank();
}
const saveState = (db, s) => db.prepare('INSERT INTO family_bingo (event, state) VALUES (?, ?) ON CONFLICT(event) DO UPDATE SET state = excluded.state').bind(EVENT, JSON.stringify(s)).run();

// What a player's phone may know. The newest ball stays hidden until the organiser's reveal is over.
function playerView(s, claim) {
  const called = s.showCalls ? (clock.now() < s.drawnAt + REVEAL_MS ? s.called.slice(0, -1) : s.called) : [];
  const last = s.winners[s.winners.length - 1];
  return {
    status: s.status, round: s.round, pattern: s.pattern, prize: PRIZE, showCalls: s.showCalls, called,
    win: s.status === 'won' && last ? last : null,
    wins: s.winners.length,
    claim: claim ? claim.status : null
  };
}

async function body(request) {
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) return null;
  try {
    const text = await request.text();
    if (text.length > 4000) return null;
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}
const cardOf = async (db, name) => {
  const row = await db.prepare('SELECT card FROM family_bingo_cards WHERE event = ? AND name = ?').bind(EVENT, name).first();
  return row ? JSON.parse(row.card) : null;
};
const myClaim = (db, name, round) => db.prepare('SELECT id, status FROM family_bingo_claims WHERE event = ? AND name = ? AND round = ? ORDER BY id DESC').bind(EVENT, name, round).first();

export async function handleFamilyBingo(request, env) {
  const url = new URL(request.url);
  const live = url.hostname === 'belpire.com' || url.hostname.endsWith('.belpire.com');
  if (live && !isFamilyHost(url.hostname)) return fail(404, 'not_found', 'Not here.');
  if (!env.DB) return fail(503, 'not_configured', 'Bingo is not set up yet.');
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return fail(403, 'bad_origin', 'That request did not come from this page.');
  const data = await body(request);
  if (!data) return fail(400, 'bad_request', 'Send JSON.');
  const path = url.pathname.slice('/api/family/bingo'.length);
  const db = env.DB;
  await tables(db);

  if (path.startsWith('/host/')) {
    if (!env.FAMILY_ADMIN_CODE) return fail(503, 'not_configured', 'The organiser code is not set up.');
    if (!(await sameSecret(data.code ?? '', env.FAMILY_ADMIN_CODE))) return fail(403, 'bad_code', 'That is not the organiser code.');
    const s = await loadState(db);
    const hostView = async () => {
      const { results: players } = await db.prepare('SELECT name FROM family_bingo_cards WHERE event = ? ORDER BY name').bind(EVENT).all();
      const { results: pending } = await db.prepare("SELECT id, name, dabs FROM family_bingo_claims WHERE event = ? AND round = ? AND status = 'pending' ORDER BY id").bind(EVENT, s.round).all();
      const claims = [];
      for (const c of pending) claims.push({ id: c.id, name: c.name, dabs: JSON.parse(c.dabs), card: await cardOf(db, c.name) });
      return { status: s.status, round: s.round, pattern: s.pattern, prize: PRIZE, called: s.called, showCalls: s.showCalls, drawnAt: s.drawnAt, winners: s.winners, players: players.map((p) => p.name), claims, patterns: Object.keys(PATTERNS) };
    };

    if (path === '/host/state') return json(await hostView());
    if (path === '/host/round') {
      if (!PATTERNS[data.pattern]) return fail(400, 'bad_pattern', 'Pick a pattern.');
      const next = { ...s, status: 'playing', round: s.round + 1, pattern: data.pattern, called: [], drawnAt: 0 };
      await saveState(db, next);
      Object.assign(s, next);
      return json(await hostView());
    }
    if (path === '/host/draw') {
      if (s.status !== 'playing') return fail(409, 'not_playing', 'Start a round first.');
      if (data.expect !== s.called.length) return fail(409, 'stale', 'That ball was already pulled.');
      const left = ITEMS.filter((i) => !s.called.includes(i.id));
      if (!left.length) return fail(409, 'empty', 'All 50 balls have been called.');
      const pick = left[randomIndex(left.length, clock.next32)];
      s.called.push(pick.id);
      s.drawnAt = clock.now();
      await saveState(db, s);
      return json({ id: pick.id, called: s.called.length });
    }
    if (path === '/host/calls') {
      s.showCalls = data.on === true;
      await saveState(db, s);
      return json(await hostView());
    }
    if (path === '/host/verdict') {
      const claim = await db.prepare("SELECT id, name FROM family_bingo_claims WHERE event = ? AND id = ? AND round = ? AND status = 'pending'").bind(EVENT, data.claim, s.round).first();
      if (!claim) return fail(404, 'no_claim', 'That claim is gone.');
      if (data.real === true && s.status === 'playing') {
        s.status = 'won';
        s.winners.push({ n: s.round, pattern: s.pattern, name: claim.name });
        await saveState(db, s);
        await db.prepare("UPDATE family_bingo_claims SET status = 'real' WHERE event = ? AND id = ?").bind(EVENT, claim.id).run();
        await db.prepare("UPDATE family_bingo_claims SET status = 'late' WHERE event = ? AND round = ? AND status = 'pending'").bind(EVENT, s.round).run();
      } else {
        await db.prepare("UPDATE family_bingo_claims SET status = 'fake' WHERE event = ? AND id = ?").bind(EVENT, claim.id).run();
      }
      return json(await hostView());
    }
    if (path === '/host/reset') {
      await db.batch([
        db.prepare('DELETE FROM family_bingo WHERE event = ?').bind(EVENT),
        db.prepare('DELETE FROM family_bingo_cards WHERE event = ?').bind(EVENT),
        db.prepare('DELETE FROM family_bingo_claims WHERE event = ?').bind(EVENT)
      ]);
      return json({ ok: true });
    }
    return fail(404, 'not_found', 'Not here.');
  }

  // Everything below is for players.
  const { name } = data;
  if (!NAMES.includes(name)) return fail(400, 'bad_name', 'Pick your name from the list.');
  if (env.FAMILY_CODE && !(await sameSecret(data.code ?? '', env.FAMILY_CODE))) return fail(403, 'bad_code', 'That is not the family code.');

  if (path === '/join' || path === '/state') {
    let card = await cardOf(db, name);
    if (!card && path === '/join') {
      // The first time a name joins it gets a card nobody else holds; coming back (a new phone, a reload) returns the same one.
      const { results } = await db.prepare('SELECT card FROM family_bingo_cards WHERE event = ?').bind(EVENT).all();
      const used = new Set(results.map((r) => r.card));
      let fresh;
      do { fresh = genCard(clock.next32); } while (used.has(JSON.stringify(fresh)));
      await db.prepare('INSERT OR IGNORE INTO family_bingo_cards (event, name, card) VALUES (?, ?, ?)').bind(EVENT, name, JSON.stringify(fresh)).run();
      card = await cardOf(db, name);
    }
    if (!card) return fail(409, 'not_joined', 'Join the game first.');
    const s = await loadState(db);
    const state = playerView(s, await myClaim(db, name, s.round));
    return json(path === '/join' ? { card, state } : { state });
  }

  if (path === '/claim') {
    const s = await loadState(db);
    if (s.status !== 'playing') return fail(409, 'not_playing', s.status === 'won' ? 'Someone already won this round!' : 'The round has not started.');
    const card = await cardOf(db, name);
    if (!card || !validCard(card)) return fail(409, 'not_joined', 'Join the game first.');
    const dabs = Array.isArray(data.dabs) ? [...new Set(data.dabs.filter((i) => Number.isInteger(i) && i >= 0 && i < 25))] : [];
    const open = await db.prepare("SELECT id FROM family_bingo_claims WHERE event = ? AND name = ? AND round = ? AND status = 'pending'").bind(EVENT, name, s.round).first();
    if (open) return json({ ok: true, waiting: true });
    await db.prepare("INSERT INTO family_bingo_claims (event, round, name, dabs, status, made_at) VALUES (?, ?, ?, ?, 'pending', ?)").bind(EVENT, s.round, name, JSON.stringify(dabs), clock.now()).run();
    return json({ ok: true });
  }
  return fail(404, 'not_found', 'Not here.');
}
