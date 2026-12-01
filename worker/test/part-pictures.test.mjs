import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { partImgFromQuery, handlePartImg } from '../sc-img.js';
const answer = { query: { normalized: [{ from: 'bulwark', to: 'Bulwark' }], redirects: [{ from: 'Ravager', to: 'Ravager-212' }], pages: [
  { title: 'Bulwark', thumbnail: { source: 'https://media.starcitizen.tools/thumb/a/ab/Bulwark.jpg/200px-Bulwark.jpg' } },
  { title: 'Ravager-212', thumbnail: { source: 'https://evil.example/thumb/a/ab/x.jpg/200px-x.jpg' } },
  { title: 'Nothing', missing: true }] } };

test('page images are kept only from the wiki media host and plain paths, and follow redirects and normalised titles', () => {
  const r = partImgFromQuery(answer, ['bulwark', 'Ravager', 'Nothing', 'Unasked']);
  assert.equal(r.bulwark, 'thumb/a/ab/Bulwark.jpg/200px-Bulwark.jpg'); assert.equal(r.Ravager, ''); assert.equal(r.Nothing, ''); assert.equal(r.Unasked, '');
  assert.deepEqual(partImgFromQuery(null, ['x']), { x: '' });
});

test('the picture endpoint asks the wiki once per name, remembers hits and misses, and rejects an empty request', async () => {
  const store = new Map(); const env = { SC_DATA: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } } };
  const real = globalThis.fetch; let calls = 0;
  globalThis.fetch = async (u) => { calls++; assert.match(String(u), /starcitizen\.tools\/api\.php/); return { ok: true, json: async () => ({ query: { pages: [{ title: 'Bulwark', thumbnail: { source: 'https://media.starcitizen.tools/thumb/a/ab/Bulwark.jpg/200px-Bulwark.jpg' } }] } }) }; };
  try {
    const r = await handlePartImg(new URL('https://x/api/sc-partimg?n=Bulwark&n=Mystery%20Part&n=x'), env);
    assert.equal(r.status, 200); assert.equal(r.body.images.Bulwark, 'thumb/a/ab/Bulwark.jpg/200px-Bulwark.jpg'); assert.equal(r.body.images['Mystery Part'], ''); assert.equal(calls, 1);
    const again = await handlePartImg(new URL('https://x/api/sc-partimg?n=Bulwark&n=Mystery%20Part'), env);
    assert.equal(calls, 1); assert.equal(again.body.images['Mystery Part'], '');
    assert.equal((await handlePartImg(new URL('https://x/api/sc-partimg'), env)).status, 400);
    globalThis.fetch = async () => { throw new Error('down'); };
    const down = await handlePartImg(new URL('https://x/api/sc-partimg?n=Other'), env);
    assert.equal(down.status, 200); assert.equal(down.body.images.Other, '');
  } finally { globalThis.fetch = real; }
});

const parts = [
  { id: 'a', type: 'Missile', name: 'Dominator II', size: 2, msl: { sig: 'IR', dmg: 1500, lock: 2.5, speed: 900, rmax: 4000 } },
  { id: 'b', type: 'Missile', name: 'Tempest', size: 3, msl: { sig: 'EM', dmg: 2800, lock: 4, speed: 700, rmax: 5000 } },
  { id: 'c', type: 'Missile', name: 'Bad', size: 1, msl: { sig: 'IR', dmg: 0 } },
  { id: 'd', type: 'WeaponGun', name: 'Gun', wpn: { burst: 1 } }
];
