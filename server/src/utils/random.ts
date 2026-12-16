export interface Rng {
  next(): number; // [0, 1)
  int(minInclusive: number, maxInclusive: number): number;
  pick<T>(items: readonly T[]): T;
  pickWeighted<T>(items: readonly T[], getWeight: (item: T) => number): T;
}

function hashSeed(seed: string | number): number {
  const text = String(seed);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed?: string | number): Rng {
  let state = seed === undefined ? (Math.floor(Math.random() * 0xffffffff) >>> 0) : hashSeed(seed);
  if (state === 0) state = 1;

  const next = () => {
    // Mulberry32
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    int(minInclusive: number, maxInclusive: number) {
      const min = Math.ceil(minInclusive);
      const max = Math.floor(maxInclusive);
      if (max < min) throw new Error("Invalid random int range");
      return min + Math.floor(next() * (max - min + 1));
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new Error("Cannot pick from empty array");
      return items[Math.floor(next() * items.length)];
    },
    pickWeighted<T>(items: readonly T[], getWeight: (item: T) => number): T {
      if (items.length === 0) throw new Error("Cannot pick from empty array");
      const weights = items.map((item) => {
        const w = getWeight(item);
        return Number.isFinite(w) && w > 0 ? w : 0;
      });
      const total = weights.reduce((sum, w) => sum + w, 0);
      if (total <= 0) return this.pick(items);
      let r = next() * total;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r < 0) return items[i];
      }
      return items[items.length - 1];
    },
  };
}
