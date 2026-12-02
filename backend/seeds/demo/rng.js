/** Seedable PRNG (mulberry32) so a given --seed always produces the same content. */
function createRng(seed = 42) {
  let a = (Number(seed) >>> 0) || 42;
  const next = () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => Math.floor(next() * (max - min + 1)) + min;
  const pick = (arr) => arr[Math.floor(next() * arr.length)];
  const chance = (p) => next() < p;
  const shuffle = (arr) => {
    const r = [...arr];
    for (let i = r.length - 1; i > 0; i -= 1) { const j = Math.floor(next() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
    return r;
  };
  const normal = (mean, sd) => { const u = 1 - next(); const v = next(); return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const weighted = (pairs) => {
    const total = pairs.reduce((s, [, w]) => s + w, 0);
    let r = next() * total;
    for (const [v, w] of pairs) { r -= w; if (r <= 0) return v; }
    return pairs[pairs.length - 1][0];
  };
  return { next, int, pick, chance, shuffle, normal, weighted };
}

module.exports = { createRng };
