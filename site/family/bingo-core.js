// Christmas Bingo's rules, kept pure so they can be tested. This file runs in the Worker (which makes the
// cards and checks claims) and in the browser (which shows them), so it must stay dependency-free.

import { randomIndex } from './wheel-core.js';

export const LETTERS = 'SANTA';

// Fifty things, ten for each letter of SANTA. The picture is an emoji so it looks right on every phone.
export const COLS = [
  [['Santa', '🎅'], ['Elf', '🧝'], ['Reindeer', '🦌'], ['Rudolph', '🦌🔴'], ['Sleigh', '🛷🎁'], ['Snowman', '☃️'], ['Mrs. Claus', '🤶'], ['Grinch', '🧌'], ['Frosty', '⛄'], ['Nutcracker', '💂']],
  [['Candy Cane', '🍭'], ['Gingerbread', '🏡🍪'], ['Cookies', '🍪'], ['Hot Cocoa', '☕'], ['Eggnog', '🥛'], ['Fruitcake', '🍰'], ['Marshmallow', '🍡'], ['Peppermint', '🍬'], ['Turkey', '🦃'], ['Pie', '🥧']],
  [['Stocking', '🧦'], ['Ornament', '🔴✨'], ['Wreath', '⭕🌿'], ['Tree', '🎄'], ['Star', '⭐'], ['Lights', '💡'], ['Tinsel', '✨'], ['Bow', '🎀'], ['Mistletoe', '🌿'], ['Fireplace', '🔥']],
  [['Present', '🎁'], ['Ribbon', '🎗️'], ['Wrapping Paper', '📜'], ['Gift Tag', '🏷️'], ['Letter to Santa', '✉️'], ['Gift Card', '💳'], ['Toy', '🧸'], ['Surprise', '🎉'], ['Secret Santa', '🤫'], ['Bell', '🔔']],
  [['Snowflake', '❄️'], ['Snow', '🌨️'], ['Mittens', '🧤'], ['Scarf', '🧣'], ['Sweater', '🧥'], ['Sled', '🛷'], ['Ice Skates', '⛸️'], ['Icicle', '🧊'], ['Carolers', '🎶'], ['Jingle Bells', '🔔🎶']]
];
export const ITEMS = COLS.flatMap((c, col) => c.map(([word, emoji], i) => ({ id: col * 10 + i, col, word, emoji })));
export const BY = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

// A card is 5 columns of 5 item ids (column c holds items from letter c); the centre is -1, the free space.
// Squares are numbered 0-24 across the rows, so square i is card[i % 5][Math.floor(i / 5)].
export const FREE = 12;
export const cellItem = (card, i) => card[i % 5][Math.floor(i / 5)];

export function shuffle(list, next32) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1, next32);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function genCard(next32) {
  const card = COLS.map((_, col) => shuffle(COLS[col].map((__, i) => col * 10 + i), next32).slice(0, 5));
  card[2][2] = -1;
  return card;
}
// Anything that comes back from a browser or storage must look like a real card before it is trusted.
export function validCard(card) {
  if (!Array.isArray(card) || card.length !== 5) return false;
  return card.every((col, c) => Array.isArray(col) && col.length === 5 && new Set(col).size === 5
    && col.every((v, r) => (c === 2 && r === 2 ? v === -1 : Number.isInteger(v) && Math.floor(v / 10) === c && v >= 0 && v < 50)));
}

const rows = [0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c));
const cols = [0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c));
export const PATTERNS = {
  line: { name: 'Any Line', desc: 'a row, a column or a diagonal', sets: [...rows, ...cols, [0, 6, 12, 18, 24], [4, 8, 12, 16, 20]] },
  corners: { name: 'Four Corners', desc: 'all four corners', sets: [[0, 4, 20, 24]] },
  full: { name: 'Full Card', desc: 'every square', sets: [Array.from({ length: 25 }, (_, i) => i)] }
};
export const complete = (dabbed, pattern) => PATTERNS[pattern].sets.some((s) => s.every((i) => dabbed.has(i)));

// Does a claim hold up? `dabs` are the squares the player marked (the free space always counts) and `called`
// the item ids that were really called. A claim is real when one whole pattern is marked and every square in
// it was called. Extra wrong dabs elsewhere on the card do not matter.
export function verifyClaim(card, dabs, called, pattern) {
  const seen = new Set(called);
  const dab = new Set([FREE, ...dabs.filter((i) => Number.isInteger(i) && i >= 0 && i < 25)]);
  const wasCalled = (i) => i === FREE || seen.has(cellItem(card, i));
  const sets = PATTERNS[pattern].sets;
  return {
    real: sets.some((s) => s.every((i) => dab.has(i) && wasCalled(i))),
    done: sets.some((s) => s.every((i) => dab.has(i))),
    dab,
    wasCalled,
    notCalled: [...dab].filter((i) => !wasCalled(i))
  };
}
