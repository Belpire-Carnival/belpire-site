import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { slimWeapons, handleWeapons } from '../sc-weapons.js';
const gun = (id, name, wpn, sub = 'Rifle') => ({ id, name, mfr: 'M', sub, wpn: { pellets: 1, mag: 30, mode: 'AUTO', burst: null, cooldown: null, ...wpn } });

const ship = { id: 's1', stats: { hull: 3000 }, slots: [{ id: 'sh', type: 'Shield', min: 1, max: 1, stock: 'shield1' }] };
const shield = { id: 'shield1', type: 'Shield', shield: { hp: 1500 } };
const sg = (id, name, size, burst, sustained, range, x = {}) => ({ id, name, mfr: 'M', type: 'WeaponGun', size, wpn: { burst, sustained, alpha: 10, range }, x });

const rec = (uuid, name, mfr, extra = {}) => ({ uuid, name, type: 'WeaponPersonal', manufacturer: { name: mfr }, sub_type: 'Rifle', personal_weapon: { capacity: 30, rpm: 600, fire_mode: 'Auto', modes: [{ mode: 'Auto', type: 'auto', rpm: 600 }] }, damage: { alpha: { physical: 20, energy: 0 } }, ...extra });

test('slimWeapons keeps scored weapons once each, sorted by name', () => {
  const list = slimWeapons([rec('1', 'Zed', 'A'), rec('2', 'Ace', 'A'), rec('3', 'Ace', 'A'), { uuid: '4', name: 'Grip', type: 'WeaponAttachment' }, null]);
  assert.deepEqual(list.map((w) => w.name), ['Ace', 'Zed']);
  assert.equal(list[0].wpn.rpm, 600);
  assert.equal(list[0].sub, 'Rifle');
  assert.equal('info' in list[0], false);
});

test('the weapons endpoint pages through the wiki, only follows its own host, and fails cleanly', async () => {
  const real = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url) => {
      seen.push(String(url));
      if (seen.length === 1) return new Response(JSON.stringify({ data: [rec('1', 'One', 'A')], links: { next: 'https://api.star-citizen.wiki/api/items?page=2' } }));
      if (seen.length === 2) return new Response(JSON.stringify({ data: [rec('2', 'Two', 'B')], links: { next: 'https://evil.example/steal' } }));
      throw new Error('no third page expected');
    };
    const ok = await handleWeapons({}, null);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.weapons.map((w) => w.name), ['One', 'Two']);
    assert.equal(seen.length, 2);
    assert.match(seen[0], /filter%5Btype%5D=WeaponPersonal/);
    globalThis.fetch = async () => new Response('nope', { status: 500 });
    const bad = await handleWeapons({}, null);
    assert.equal(bad.status, 502);
    assert.equal(bad.body.ready, false);
  } finally { globalThis.fetch = real; }
});
