import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanRates } from '../sc-gun-rates.js';
const rates = cleanRates(JSON.parse(readFileSync(new URL('../sc-gun-rates.json', import.meta.url), 'utf8')));

test('the shipped rates are clean and cover many guns', () => {
  assert.ok(rates.guns.length > 100);
  assert.ok(rates.guns.every((g) => g.n && g.dps > 0));
});
