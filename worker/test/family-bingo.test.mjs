import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../index.js';
import { handleFamilyBingo, resetFamilyBingoForTests, clock, REVEAL_MS, PRIZE } from '../family-bingo.js';
import { ITEMS, COLS, genCard, validCard, cellItem, complete, verifyClaim, PATTERNS, FREE } from '../../site/family/bingo-core.js';
import { fakeD1 } from './helpers/d1.mjs';

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed; };
const ADMIN = 'RINGMASTER';
let env, now;
beforeEach(() => {
  resetFamilyBingoForTests();
  env = { DB: fakeD1(), FAMILY_CODE: 'JINGLE', FAMILY_ADMIN_CODE: ADMIN };
  now = 1_000_000;
  clock.now = () => now;
  clock.next32 = rng(42);
});
const call = (path, body, extra = {}) => handleFamilyBingo(new Request(`https://family.belpire.com/api/family/bingo${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body)
}), env);
const ok = async (path, body) => { const r = await call(path, body); assert.equal(r.status, 200, `${path} ${await r.clone().text()}`); return r.json(); };
const player = (name) => ({ name, code: 'JINGLE' });
const host = (extra = {}) => ({ code: ADMIN, ...extra });

test('the game has fifty items, ten per letter, each with a picture', () => {
  assert.equal(ITEMS.length, 50);
  assert.equal(new Set(ITEMS.map((i) => i.word)).size, 50);
  COLS.forEach((c) => assert.equal(c.length, 10));
  ITEMS.forEach((i) => assert.ok(i.emoji.length > 0));
});

test('every dealt card is valid: five distinct items per letter and a free centre', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const card = genCard(rng(seed));
    assert.ok(validCard(card));
    assert.equal(cellItem(card, FREE), -1);
  }
  assert.ok(!validCard([[1, 2, 3, 4, 5]]));
  const bad = genCard(rng(1)); bad[0][0] = 15;
  assert.ok(!validCard(bad), 'an item from the wrong letter is refused');
});

test('patterns: lines, corners and the full card', () => {
  assert.ok(complete(new Set([0, 1, 2, 3, 4]), 'line'));
  assert.ok(complete(new Set([0, 6, 12, 18, 24]), 'line'));
  assert.ok(!complete(new Set([0, 1, 2, 3, 9]), 'line'));
  assert.ok(complete(new Set([0, 4, 20, 24]), 'corners'));
  assert.ok(!complete(new Set([0, 4, 20]), 'corners'));
  assert.ok(complete(new Set(Array.from({ length: 25 }, (_, i) => i)), 'full'));
});

test('verifyClaim: real only when the whole pattern was really called', () => {
  const card = genCard(rng(7));
  const corners = [0, 4, 20, 24];
  const items = corners.map((i) => cellItem(card, i));
  assert.equal(verifyClaim(card, corners, items, 'corners').real, true);
  const fake = verifyClaim(card, corners, items.slice(0, 3), 'corners');
  assert.equal(fake.real, false); assert.equal(fake.done, true); assert.deepEqual(fake.notCalled, [corners[3]]);
  assert.equal(verifyClaim(card, [0, 4], items, 'corners').done, false);
  assert.equal(verifyClaim(card, [...corners, 3, 99, -1, 'x'], items, 'corners').real, true, 'stray or invalid squares are ignored');
  assert.equal(verifyClaim(card, [0, 1, 2, 3, 4], [], 'line').real, false);
  assert.equal(PATTERNS.line.sets.length, 12);
});

test('joining needs the family code and a real name, and a name keeps its card', async () => {
  assert.equal((await call('/join', { name: 'Ryan', code: 'wrong' })).status, 403);
  assert.equal((await call('/join', { name: 'Santa', code: 'JINGLE' })).status, 400);
  const a = await ok('/join', player('Ryan'));
  assert.ok(validCard(a.card));
  const again = await ok('/join', player('Ryan'));
  assert.deepEqual(again.card, a.card, 'same card on a new phone');
  const names = ['Jessie', 'Krystal', 'Hayden', 'Jordan', 'Meliah', 'Addie', 'Eddie', 'Rena', 'Jeremy', 'Brandon'];
  const cards = new Set([JSON.stringify(a.card)]);
  for (const n of names) cards.add(JSON.stringify((await ok('/join', player(n))).card));
  assert.equal(cards.size, 11, 'every player holds a different card');
});

test('without a family code set, anyone on the family host may join', async () => {
  env.FAMILY_CODE = undefined;
  assert.ok(validCard((await ok('/join', { name: 'Ryan' })).card));
});

test('the organiser code guards every host call, and an unset code answers 503', async () => {
  assert.equal((await call('/host/state', { code: 'nope' })).status, 403);
  assert.equal((await call('/host/state', {})).status, 403);
  env.FAMILY_ADMIN_CODE = undefined;
  assert.equal((await call('/host/state', { code: 'x' })).status, 503);
});

test('players cannot reach host calls with the family code, and posting from another site is refused', async () => {
  assert.equal((await call('/host/draw', { code: 'JINGLE', expect: 0 })).status, 403);
  const r = await call('/state', player('Ryan'), { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  const get = await handleFamilyBingo(new Request('https://family.belpire.com/api/family/bingo/state'), env);
  assert.equal(get.status, 405);
  const live = await handleFamilyBingo(new Request('https://belpire.com/api/family/bingo/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), env);
  assert.equal(live.status, 404, 'only the family address answers on the live site');
});

test('a round: the game master pulls balls, and players never learn what was called', async () => {
  await ok('/join', player('Ryan'));
  assert.equal((await call('/host/draw', host({ expect: 0 }))).status, 409, 'no round yet');
  const started = await ok('/host/round', host({ pattern: 'corners' }));
  assert.equal(started.round, 1); assert.equal(started.status, 'playing'); assert.deepEqual(started.called, []);
  const seen = new Set();
  for (let n = 0; n < 50; n++) {
    const r = await ok('/host/draw', host({ expect: n }));
    assert.ok(!seen.has(r.id)); seen.add(r.id);
  }
  assert.equal(seen.size, 50, 'every ball comes out exactly once');
  assert.equal((await call('/host/draw', host({ expect: 50 }))).status, 409);
  const { state } = await ok('/state', player('Ryan'));
  assert.deepEqual(state.called, [], 'phones see nothing unless the game master allows it');
  assert.equal(state.round, 1); assert.equal(state.prize, PRIZE);
});

test('a stale draw (a double tap) is refused so a ball is never skipped', async () => {
  await ok('/host/round', host({ pattern: 'line' }));
  await ok('/host/draw', host({ expect: 0 }));
  assert.equal((await call('/host/draw', host({ expect: 0 }))).status, 409);
});

test('calls on phones: off by default, and the newest ball waits for the reveal', async () => {
  await ok('/join', player('Ryan'));
  await ok('/host/round', host({ pattern: 'line' }));
  await ok('/host/calls', host({ on: true }));
  const first = await ok('/host/draw', host({ expect: 0 }));
  let { state } = await ok('/state', player('Ryan'));
  assert.deepEqual(state.called, [], 'hidden while the machine is still spinning');
  now += REVEAL_MS + 1;
  ({ state } = await ok('/state', player('Ryan')));
  assert.deepEqual(state.called, [first.id]);
  await ok('/host/calls', host({ on: false }));
  ({ state } = await ok('/state', player('Ryan')));
  assert.deepEqual(state.called, []);
});

test('a real bingo wins the round; the game master sees only the claiming card', async () => {
  const a = await ok('/join', player('Ryan'));
  await ok('/join', player('Jessie'));
  await ok('/host/round', host({ pattern: 'corners' }));
  let hs = await ok('/host/state', host());
  assert.deepEqual(hs.players, ['Jessie', 'Ryan']);
  assert.deepEqual(hs.claims, [], 'no cards are shown until someone calls bingo');
  assert.ok(!JSON.stringify(hs).includes('"card"'));
  // call every corner item of Ryan's card
  const need = [0, 4, 20, 24].map((i) => cellItem(a.card, i));
  let n = 0;
  while (!need.every((id) => hs.called.includes(id))) { await ok('/host/draw', host({ expect: n++ })); hs = await ok('/host/state', host()); }
  assert.equal((await ok('/claim', { ...player('Ryan'), dabs: [0, 4, 20, 24] })).ok, true);
  hs = await ok('/host/state', host());
  assert.equal(hs.claims.length, 1); assert.equal(hs.claims[0].name, 'Ryan');
  assert.deepEqual(hs.claims[0].card, a.card);
  assert.equal(verifyClaim(hs.claims[0].card, hs.claims[0].dabs, hs.called, hs.pattern).real, true);
  hs = await ok('/host/verdict', host({ claim: hs.claims[0].id, real: true }));
  assert.equal(hs.status, 'won'); assert.deepEqual(hs.winners, [{ n: 1, pattern: 'corners', name: 'Ryan' }]);
  const { state } = await ok('/state', player('Jessie'));
  assert.equal(state.win.name, 'Ryan'); assert.equal(state.status, 'won');
  assert.equal((await call('/claim', { ...player('Jessie'), dabs: [0, 4, 20, 24] })).status, 409, 'the round is over');
  assert.equal((await call('/host/draw', host({ expect: n }))).status, 409, 'no more balls after a win');
});

test('a fake bingo is turned down and the player can keep playing', async () => {
  await ok('/join', player('Eddie'));
  await ok('/host/round', host({ pattern: 'corners' }));
  await ok('/claim', { ...player('Eddie'), dabs: [0, 4, 20, 24] });
  await ok('/claim', { ...player('Eddie'), dabs: [0, 4, 20, 24] }); // a second press does not pile up
  let hs = await ok('/host/state', host());
  assert.equal(hs.claims.length, 1);
  assert.equal(verifyClaim(hs.claims[0].card, hs.claims[0].dabs, hs.called, hs.pattern).real, false);
  assert.equal((await ok('/state', player('Eddie'))).state.claim, 'pending');
  hs = await ok('/host/verdict', host({ claim: hs.claims[0].id, real: false }));
  assert.equal(hs.status, 'playing'); assert.deepEqual(hs.claims, []);
  assert.equal((await ok('/state', player('Eddie'))).state.claim, 'fake');
  assert.equal((await ok('/claim', { ...player('Eddie'), dabs: [0, 4, 20, 24] })).ok, true, 'they may try again');
  assert.equal((await call('/host/verdict', host({ claim: 9999, real: true }))).status, 404);
});

test('a new round clears the balls and old claims; reset wipes the game', async () => {
  const a = await ok('/join', player('Ryan'));
  await ok('/host/round', host({ pattern: 'line' }));
  await ok('/host/draw', host({ expect: 0 }));
  await ok('/claim', { ...player('Ryan'), dabs: [0] });
  const r2 = await ok('/host/round', host({ pattern: 'full' }));
  assert.equal(r2.round, 2); assert.deepEqual(r2.called, []); assert.deepEqual(r2.claims, []);
  assert.equal((await call('/host/round', host({ pattern: 'nonsense' }))).status, 400);
  assert.deepEqual((await ok('/join', player('Ryan'))).card, a.card, 'cards last across rounds');
  await ok('/host/reset', host());
  const hs = await ok('/host/state', host());
  assert.equal(hs.round, 0); assert.deepEqual(hs.players, []);
  assert.equal((await call('/state', player('Ryan'))).status, 409, 'must join again after a reset');
});

test('the Worker routes the bingo API and serves the page from the family folder', async () => {
  const r = await worker.fetch(new Request('https://family.belpire.com/api/family/bingo/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ryan' }) }), { ...env, ASSETS: { fetch: async () => new Response('no') } }, {});
  assert.equal(r.status, 403, 'reached the bingo handler (family code required)');
  const seen = [];
  const res = await worker.fetch(new Request('https://family.belpire.com/gabonsaint/bingo.js'), { ASSETS: { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('ok'); } } }, {});
  assert.equal(res.status, 200); assert.deepEqual(seen, ['/family/gabonsaint/bingo.js']);
});

test('the bingo page keeps to the site rules: no inline script or style, no outside origins, no innerHTML', async () => {
  const html = await readFile(new URL('../../site/family/gabonsaint/index.html', import.meta.url), 'utf8');
  const js = await readFile(new URL('../../site/family/gabonsaint/bingo.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../../site/family/gabonsaint/bingo.css', import.meta.url), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'no inline scripts');
  assert.ok(!/\sstyle\s*=/i.test(html), 'no style attributes');
  assert.ok(!/<style/i.test(html));
  assert.ok(!/https?:\/\//.test(html.replace(/https?:\/\/(www\.)?w3\.org/g, '')), 'no outside links');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|eval\(|setAttribute\(['"]style/.test(js));
  assert.ok(!/https?:\/\//.test(js) && !/@import|url\(/.test(css));
  assert.match(html, /name="robots" content="noindex/);
  // every id the script looks up exists in the page
  for (const m of js.matchAll(/\$\('([A-Za-z]+)'\)/g)) assert.ok(html.includes(`id="${m[1]}"`), `#${m[1]} is in the page`);
});
