const DICE_STREAM_SALT = 0x243f6a88;
const EVENT_STREAM_SALT = 0xb7e15162;

export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) {
    return 1;
  }
  return Math.trunc(seed) >>> 0;
}

function mix32(value: number): number {
  let h = value >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function splitmix32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 16), 0x85ebca6b);
    t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35);
    return ((t ^ (t >>> 16)) >>> 0) / 0x100000000;
  };
}

function sampleStream(seed: number, salt: number, index: number): number {
  const rng = splitmix32(mix32((normalizeSeed(seed) ^ salt) >>> 0));
  let value = 0;
  for (let i = 0; i <= index; i += 1) {
    value = rng();
  }
  return value;
}

/**
 * Roll a deterministic 1-6 die for a given 1-based round from the dedicated dice RNG stream.
 * Choices and landing events never affect this sequence.
 */
export function rollDieForRound(seed: number, round: number): number {
  const u = sampleStream(seed, DICE_STREAM_SALT, round - 1);
  return Math.floor(u * 6) + 1;
}

/**
 * Draw an item from a pool using the dedicated event RNG stream, indexed by prior event draw count.
 */
export function drawFromEventPool<T>(seed: number, drawIndex: number, pool: readonly T[]): T {
  const u = sampleStream(seed, EVENT_STREAM_SALT, drawIndex);
  const idx = Math.floor(u * pool.length);
  return pool[idx];
}
