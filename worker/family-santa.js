// The family Christmas hub's Secret Santa (family.belpire.com). The Worker makes the whole draw once, with
// crypto randomness, and keeps it in D1; each person's one spin only reveals their own line of it, and the
// page just animates the wheel onto that name. Nobody is signed in, so:
//   - a spin is locked to the browser that made it (a random token the page keeps; only its hash is stored),
//     and only that browser can look the answer up again;
//   - if the FAMILY_CODE runtime secret is set, every spin needs that shared family code;
//   - the organiser's FAMILY_ADMIN_CODE can hand a name back to its owner (unlock) or start the draw over.
//
//   GET  /api/family/santa           { names, spun: [names], codeNeeded }
//   POST /api/family/santa/spin      { name, token, code? } → { recipient, first }
//   POST /api/family/santa/unlock    { code, name }  the next browser to spin that name sees the same answer
//   POST /api/family/santa/reset     { code }        wipes the draw; everyone spins again

import { NAMES, drawSanta } from '../site/family/wheel-core.js';
import { isFamilyHost } from './family.js';

const EVENT = 'christmas-2026';
const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status, error, message) => json({ error, message }, status);
export const clock = { next32: () => crypto.getRandomValues(new Uint32Array(1))[0] };

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Compares two secrets without leaking where they differ (both are hashed first, so lengths match).
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

let ready = null;
async function table(db) {
  ready ??= db.prepare('CREATE TABLE IF NOT EXISTS family_santa (event TEXT NOT NULL, giver TEXT NOT NULL, recipient TEXT NOT NULL, token_hash TEXT, spun_at INTEGER, PRIMARY KEY (event, giver))').run().catch((e) => { ready = null; throw e; });
  return ready;
}
export const resetFamilySantaForTests = () => { ready = null; };

// Makes the draw the first time anyone needs it. All 14 lines go in as one transaction and a second attempt
// changes nothing, so two people arriving together still share one draw.
async function ensureDraw(db) {
  const have = await db.prepare('SELECT COUNT(*) AS n FROM family_santa WHERE event = ?').bind(EVENT).first();
  if (have?.n === NAMES.length) return;
  const draw = drawSanta(NAMES, clock.next32);
  await db.batch(NAMES.map((giver) => db.prepare('INSERT OR IGNORE INTO family_santa (event, giver, recipient) VALUES (?, ?, ?)').bind(EVENT, giver, draw[giver])));
}

async function body(request) {
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) return null;
  try {
    const text = await request.text();
    if (text.length > 2000) return null;
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}

export async function handleFamilySanta(request, env) {
  const url = new URL(request.url);
  // On the live site only the family address answers; local dev and preview hosts may use it too.
  const live = url.hostname === 'belpire.com' || url.hostname.endsWith('.belpire.com');
  if (live && !isFamilyHost(url.hostname)) return fail(404, 'not_found', 'Not here.');
  if (!env.DB) return fail(503, 'not_configured', 'The wheel is not set up yet.');
  const path = url.pathname.slice('/api/family/santa'.length);
  await table(env.DB);

  if (path === '' && (request.method === 'GET' || request.method === 'HEAD')) {
    const { results } = await env.DB.prepare('SELECT giver FROM family_santa WHERE event = ? AND spun_at IS NOT NULL').bind(EVENT).all();
    return json({ names: NAMES, spun: results.map((r) => r.giver), codeNeeded: Boolean(env.FAMILY_CODE) });
  }
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
  // Only the page itself may post (a form on another site cannot).
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return fail(403, 'bad_origin', 'That request did not come from this page.');
  const data = await body(request);
  if (!data) return fail(400, 'bad_request', 'Send JSON.');

  if (path === '/spin') {
    const { name, token } = data;
    if (!NAMES.includes(name)) return fail(400, 'bad_name', 'Pick your name from the list.');
    if (typeof token !== 'string' || !TOKEN.test(token)) return fail(400, 'bad_token', 'Reload the page and try again.');
    if (env.FAMILY_CODE && !(await sameSecret(data.code ?? '', env.FAMILY_CODE))) return fail(403, 'bad_code', 'That is not the family code.');
    await ensureDraw(env.DB);
    const hash = await sha256(token);
    // The first browser to spin a name claims it; the claim is one conditional UPDATE, so two can't both win.
    const claim = await env.DB.prepare('UPDATE family_santa SET token_hash = ?, spun_at = ? WHERE event = ? AND giver = ? AND spun_at IS NULL').bind(hash, Date.now(), EVENT, name).run();
    const row = await env.DB.prepare('SELECT recipient, token_hash FROM family_santa WHERE event = ? AND giver = ?').bind(EVENT, name).first();
    if (!row) return fail(500, 'no_draw', 'The draw is missing. Try again.');
    if (row.token_hash !== hash) return fail(409, 'already_spun', `${name} has already spun. If that was not you, ask Brandon to unlock your name.`);
    return json({ recipient: row.recipient, first: claim.meta?.changes === 1 });
  }

  if (path === '/unlock' || path === '/reset') {
    if (!env.FAMILY_ADMIN_CODE) return fail(503, 'not_configured', 'The organiser code is not set up.');
    if (!(await sameSecret(data.code ?? '', env.FAMILY_ADMIN_CODE))) return fail(403, 'bad_code', 'That is not the organiser code.');
    if (path === '/reset') {
      await env.DB.prepare('DELETE FROM family_santa WHERE event = ?').bind(EVENT).run();
      return json({ ok: true });
    }
    if (!NAMES.includes(data.name)) return fail(400, 'bad_name', 'Pick a name from the list.');
    await env.DB.prepare('UPDATE family_santa SET token_hash = NULL, spun_at = NULL WHERE event = ? AND giver = ?').bind(EVENT, data.name).run();
    return json({ ok: true });
  }
  return fail(404, 'not_found', 'Not here.');
}
