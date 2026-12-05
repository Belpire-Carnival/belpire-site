import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../index.js';
import { familyRoute } from '../family.js';
import { handleFamilySanta, resetFamilySantaForTests } from '../family-santa.js';
import { NAMES, drawSanta, randomIndex, wheelFor, landingAngle } from '../../site/family/wheel-core.js';
import { MELODY, BASS, beats } from '../../site/family/music.js';
import { fakeD1 } from './helpers/d1.mjs';

const route = (u) => familyRoute(new URL(u));
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed; };

test('family.belpire.com maps onto site/family/, keeping shared fonts, and leaves the API alone', () => {
  assert.deepEqual(route('https://family.belpire.com/'), { path: '/family/' });
  assert.deepEqual(route('https://family.belpire.com/family.css'), { path: '/family/family.css' });
  assert.deepEqual(route('https://family.belpire.com/fonts.css'), { path: '/fonts.css' });
  assert.deepEqual(route('https://family.belpire.com/fonts/barlow-400.woff2'), { path: '/fonts/barlow-400.woff2' });
  assert.equal(route('https://family.belpire.com/api/family/santa'), null);
  assert.deepEqual(route('https://family.belpire.com/favicon.svg'), { path: '/family/favicon.svg' }, 'its own Christmas tree icon');
  assert.deepEqual(route('https://family.belpire.com/apple-touch-icon.png'), { path: '/family/apple-touch-icon.png' });
  assert.deepEqual(route('https://belpire.com/family/'), { redirect: 'https://family.belpire.com/', status: 301 });
  assert.equal(route('https://belpire.com/familiar/'), null);
  assert.equal(route('https://preview.example.workers.dev/family/'), null);
});

test('the Worker serves the family subdomain from the static files', async () => {
  const seen = [];
  const env = { ASSETS: { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('ok'); } } };
  const res = await worker.fetch(new Request('https://family.belpire.com/family.js'), env, {});
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ['/family/family.js']);
});

test('the wheel has the fourteen names, and each person\'s wheel leaves only themselves off', () => {
  assert.equal(NAMES.length, 14);
  assert.equal(new Set(NAMES).size, 14);
  for (const n of NAMES) {
    const w = wheelFor(n);
    assert.equal(w.length, 13);
    assert.ok(!w.includes(n));
  }
});

test('a draw gives everyone exactly one person, never themselves', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const d = drawSanta(NAMES, rng(seed));
    assert.deepEqual(Object.keys(d), NAMES);
    assert.deepEqual(Object.values(d).slice().sort(), NAMES.slice().sort(), 'everyone receives one gift');
    for (const n of NAMES) assert.notEqual(d[n], n);
  }
  assert.throws(() => drawSanta(['Solo'], rng(1)));
});

test('randomIndex stays in range and rejects the biased tail', () => {
  const feed = [0xffffffff, 7];
  assert.equal(randomIndex(3, () => feed.shift()), 1, '0xffffffff is past the last whole multiple of 3');
  const r = rng(9);
  for (let i = 0; i < 2000; i++) { const x = randomIndex(13, r); assert.ok(x >= 0 && x < 13); }
});

test('the wheel stops with the chosen slice under the pointer, after spinning forward', () => {
  const full = Math.PI * 2;
  for (const from of [0, 1, 40.5]) for (let i = 0; i < 13; i++) for (const off of [-0.5, 0, 0.5]) {
    const a = landingAngle(i, 13, from, 6, off);
    assert.ok(a >= from + 6 * full - 1e-9, 'always at least six turns on');
    // the point now under the pointer sits at -a on the wheel; it must fall inside slice i
    const at = (((-a % full) + full) % full) / (full / 13);
    assert.ok(at > i && at < i + 1, `slice ${i}: ${at}`);
  }
});

// ---------------------------------------------------------------- the API
const T1 = 'a'.repeat(32);
const T2 = 'b'.repeat(32);
let env;
const call = (path, body, extra = {}) => handleFamilySanta(new Request(`https://family.belpire.com/api/family/santa${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://family.belpire.com', ...extra }, body: JSON.stringify(body) } : {}), env);
beforeEach(() => { resetFamilySantaForTests(); env = { DB: fakeD1() }; });

test('one spin per person: the answer never changes and only the spinning browser can see it again', async () => {
  let r = await call('');
  assert.deepEqual(await r.json(), { names: NAMES, spun: [], codeNeeded: false });
  r = await call('/spin', { name: 'Brandon', token: T1 });
  const first = await r.json();
  assert.equal(r.status, 200);
  assert.equal(first.first, true);
  assert.ok(NAMES.includes(first.recipient) && first.recipient !== 'Brandon');
  r = await call('/spin', { name: 'Brandon', token: T1 });
  assert.deepEqual(await r.json(), { recipient: first.recipient, first: false }, 'looking again is not a second spin');
  r = await call('/spin', { name: 'Brandon', token: T2 });
  assert.equal(r.status, 409);
  assert.ok(!JSON.stringify(await r.json()).includes(first.recipient) || first.recipient === 'Brandon', 'a refusal never names the recipient');
  assert.deepEqual((await (await call('')).json()).spun, ['Brandon']);
});

test('when everyone has spun, every name was given out exactly once', async () => {
  const got = [];
  for (const [i, name] of NAMES.entries()) {
    const r = await call('/spin', { name, token: String(i).padStart(2, '0').repeat(16) });
    const out = await r.json();
    assert.notEqual(out.recipient, name);
    got.push(out.recipient);
  }
  assert.deepEqual(got.slice().sort(), NAMES.slice().sort());
});

test('bad input is refused', async () => {
  assert.equal((await call('/spin', { name: 'Grinch', token: T1 })).status, 400);
  assert.equal((await call('/spin', { name: 'Jessie', token: 'short' })).status, 400);
  assert.equal((await call('/spin', { name: 'Jessie', token: T1 }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await handleFamilySanta(new Request('https://belpire.com/api/family/santa'), env)).status, 404, 'only on the family host');
  assert.equal((await handleFamilySanta(new Request('https://bureau.belpire.com/api/family/santa'), env)).status, 404);
  assert.equal((await call('/reset', { code: 'x' })).status, 503, 'no organiser code set, no reset');
});

test('with a family code set, a spin needs it', async () => {
  env.FAMILY_CODE = 'candy-cane';
  assert.equal((await (await call('')).json()).codeNeeded, true);
  assert.equal((await call('/spin', { name: 'Jessie', token: T1 })).status, 403);
  assert.equal((await call('/spin', { name: 'Jessie', token: T1, code: 'nope' })).status, 403);
  assert.deepEqual((await (await call('')).json()).spun, [], 'a refused spin claims nothing');
  assert.equal((await call('/spin', { name: 'Jessie', token: T1, code: 'candy-cane' })).status, 200);
});

test('the organiser can unlock a name (same answer on a new phone) or start over', async () => {
  env.FAMILY_ADMIN_CODE = 'north-pole';
  const first = await (await call('/spin', { name: 'Rena', token: T1 })).json();
  assert.equal((await call('/unlock', { code: 'wrong', name: 'Rena' })).status, 403);
  assert.equal((await call('/unlock', { code: 'north-pole', name: 'Rena' })).status, 200);
  const again = await (await call('/spin', { name: 'Rena', token: T2 })).json();
  assert.equal(again.recipient, first.recipient);
  assert.equal((await call('/spin', { name: 'Rena', token: T1 })).status, 409, 'the old phone is locked out');
  assert.equal((await call('/reset', { code: 'north-pole' })).status, 200);
  assert.deepEqual((await (await call('')).json()).spun, []);
});

test('the family page follows the site rules: no inline styles or scripts, not indexed', async () => {
  const html = await readFile(new URL('../../site/family/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /\sstyle=|<style|<script(?![^>]*\ssrc=)/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/family\.belpire\.com\/og\.jpg">/);
  await readFile(new URL('../../site/family/og.jpg', import.meta.url));
  assert.match(html, /Welcome to <span>Belpire's<\/span> Christmas Hub/);
});

test('only family pages may frame the Spotify player', async () => {
  const CSP = "default-src 'self'; frame-ancestors 'none'";
  const env = { ASSETS: { fetch: async (req) => new Response('<p>hi</p>', { headers: { 'Content-Type': new URL(req.url).pathname.endsWith('.css') ? 'text/css' : 'text/html', 'Content-Security-Policy': CSP } }) } };
  const page = await worker.fetch(new Request('https://family.belpire.com/'), env, {});
  assert.equal(page.headers.get('Content-Security-Policy'), `${CSP}; frame-src https://open.spotify.com`);
  assert.equal(await page.text(), '<p>hi</p>');
  const css = await worker.fetch(new Request('https://family.belpire.com/family.css'), env, {});
  assert.equal(css.headers.get('Content-Security-Policy'), CSP);
  const bureau = await worker.fetch(new Request('https://bureau.belpire.com/'), env, {});
  assert.equal(bureau.headers.get('Content-Security-Policy'), CSP, 'the Bureau is untouched');
});

test('the music box tune and its bass line are the same length, in whole 3/4 bars', () => {
  assert.equal(beats(MELODY), beats(BASS));
  assert.equal(beats(MELODY) % 3, 0);
});
