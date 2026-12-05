// The Secret Santa wheel's rules, kept pure so they can be tested. This file runs in the Worker (which makes
// the draw) and in the browser (which only shows it), so it must stay dependency-free.

export const NAMES = ['Brandon', 'Jessie', 'Mom/Nana/Julie', 'Krystal', 'Jeremy', 'Hayden', 'Jordan', 'Meliah', 'Ryan', 'Uncle Brian', 'Uncle Jeff', 'Addie', 'Eddie', 'Rena'];

// An unbiased index below n from a source of random 32-bit integers (rejection sampling, no modulo bias).
export function randomIndex(n, next32) {
  const limit = Math.floor(0x100000000 / n) * n;
  let x = next32();
  while (x >= limit) x = next32();
  return x % n;
}

// The whole draw at once: a shuffle in which nobody gets themselves, so every name gives one gift and gets
// one. Returns { giver: recipient }. Shuffles are redrawn until none is a self-match (about 2.7 tries).
export function drawSanta(names, next32) {
  if (names.length < 2) throw new Error('a draw needs at least two people');
  for (;;) {
    const to = names.slice();
    for (let i = to.length - 1; i > 0; i--) {
      const j = randomIndex(i + 1, next32);
      [to[i], to[j]] = [to[j], to[i]];
    }
    if (to.every((n, i) => n !== names[i])) return Object.fromEntries(names.map((n, i) => [n, to[i]]));
  }
}

// The names on one person's wheel: everyone but them, in the usual order.
export const wheelFor = (name, names = NAMES) => names.filter((n) => n !== name);

// Where the wheel must stop (radians, clockwise) so slice `index` of `count` sits under the pointer at the
// top, after at least `turns` full turns on from `from`. `offset` (-0.5..0.5) lands off-centre in the slice.
export function landingAngle(index, count, from = 0, turns = 6, offset = 0) {
  const full = Math.PI * 2;
  const slice = full / count;
  const target = -(index + 0.5 + offset * 0.7) * slice; // slice 0 starts at the pointer and runs clockwise
  return Math.ceil(from / full) * full + turns * full + (((target % full) + full) % full);
}
