// Zero-dependency deterministic property-based testing engine with automatic shrinking.
import { inspect, isDeepStrictEqual } from 'node:util';

export function createRng(seed = 0x5eed1234) {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    pick(items) {
      return items[this.int(0, items.length - 1)];
    },
  };
}

function* shrinkInt(n, min, max) {
  const target = Math.max(min, Math.min(max, 0));
  if (n === target) return;
  yield target;
  let cur = n;
  while (Math.abs(cur - target) > 1) {
    cur = target + Math.trunc((cur - target) / 2);
    if (cur !== n) yield cur;
  }
  const step = n > target ? n - 1 : n + 1;
  if (step !== target && step !== n) yield step;
}

function* shrinkArray(arr, shrinkItem, minLen = 0) {
  if (minLen === 0 && arr.length) yield [];
  let half = Math.floor(arr.length / 2);
  if (half >= minLen && half > 0) {
    yield arr.slice(0, half);
    yield arr.slice(arr.length - half);
  }
  for (let i = 0; i < arr.length; i++) {
    if (arr.length - 1 >= minLen) yield [...arr.slice(0, i), ...arr.slice(i + 1)];
  }
  if (shrinkItem) {
    for (let i = 0; i < arr.length; i++) {
      for (const smaller of shrinkItem(arr[i])) {
        const next = arr.slice();
        next[i] = smaller;
        yield next;
      }
    }
  }
}

function* shrinkString(str, minLen = 0) {
  // Generators count Unicode code points. Shrinking must preserve that domain.
  for (const chars of shrinkArray(Array.from(str), null, minLen)) yield chars.join('');
}

const ASCII_ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-./:@ ';
const UNICODE_POOL = [
  ...'abcXYZ0129_-./:@ \n\t',
  ...'中文短词测试边界恢复摘要决策',
  '\uD83D\uDE80', '\uD83E\uDDEA', '\u00E9', '\u2014', '\u0000', '\u001f',
];

export const gen = {
  const: value => ({ sample: () => value, shrink: function* () {} }),
  bool: () => ({ accepts: v => typeof v === 'boolean', sample: rng => rng.next() < 0.5, shrink: function* (v) { if (v) yield false; } }),
  int: (min = -1000, max = 1000) => ({
    sample: rng => rng.int(min, max),
    accepts: v => Number.isSafeInteger(v) && v >= min && v <= max,
    shrink: v => shrinkInt(v, min, max),
  }),
  nat: (max = 1000) => gen.int(0, max),
  float: (min = 0, max = 1e6) => ({
    sample: rng => min + rng.next() * (max - min),
    accepts: v => Number.isFinite(v) && v >= min && v <= max,
    shrink: function* (v) {
      if (v !== min) yield min;
      const rounded = Math.trunc(v);
      if (rounded !== v && rounded >= min && rounded <= max) yield rounded;
    },
  }),
  oneOf: (...items) => {
    if (!items.length) throw Error('oneOf requires alternatives');
    const gens = items.map(x => (x && typeof x.sample === 'function' ? x : gen.const(x)));
    return {
      sample: rng => rng.pick(gens).sample(rng),
      shrink: function* (v) {
        for (const g of gens) if (g.shrink && g.accepts?.(v)) yield* g.shrink(v);
      },
    };
  },
  asciiString: (minLen = 0, maxLen = 40) => ({
    sample(rng) {
      const len = rng.int(minLen, maxLen);
      let s = '';
      for (let i = 0; i < len; i++) s += ASCII_ALPHA[rng.int(0, ASCII_ALPHA.length - 1)];
      return s;
    },
    accepts: s => typeof s === 'string' && Array.from(s).length >= minLen && Array.from(s).length <= maxLen,
    shrink: s => shrinkString(s, minLen),
  }),
  unicodeString: (minLen = 0, maxLen = 40) => ({
    sample(rng) {
      const len = rng.int(minLen, maxLen);
      let s = '';
      for (let i = 0; i < len; i++) s += UNICODE_POOL[rng.int(0, UNICODE_POOL.length - 1)];
      return s;
    },
    accepts: s => typeof s === 'string' && Array.from(s).length >= minLen && Array.from(s).length <= maxLen,
    shrink: s => shrinkString(s, minLen),
  }),
  array: (itemGen, minLen = 0, maxLen = 20) => ({
    sample(rng) {
      const len = rng.int(minLen, maxLen);
      return Array.from({ length: len }, () => itemGen.sample(rng));
    },
    accepts: arr => Array.isArray(arr) && arr.length >= minLen && arr.length <= maxLen && arr.every(v => itemGen.accepts?.(v)),
    shrink: arr => shrinkArray(arr, itemGen.shrink, minLen),
  }),
  record: shape => {
    const entries = Object.entries(shape);
    return {
      sample(rng) {
        const out = {};
        for (const [k, g] of entries) out[k] = g.sample(rng);
        return out;
      },
      shrink: function* (obj) {
        for (const [k, g] of entries) {
          if (!g.shrink) continue;
          for (const smaller of g.shrink(obj[k])) yield { ...obj, [k]: smaller };
        }
      },
    };
  },
  map: (baseGen, fn) => ({
    sample: rng => fn(baseGen.sample(rng)),
    shrink: function* () {},
  }),
};

export async function forAll(generator, predicate, { runs = 80, seed = Number(process.env.OMD_PBT_SEED || 0x20261206), maxShrinks = 64, label = 'property' } = {}) {
  if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(runs) || runs < 1 || !Number.isSafeInteger(maxShrinks) || maxShrinks < 0)
    throw new RangeError('Expected an integer seed, positive runs and nonnegative maxShrinks');
  const rng = createRng(seed);
  for (let i = 0; i < runs; i++) {
    // Failure has a separate tag because a cancelled operation can reject
    // with false, null, 0 or undefined. Preserve its original reason.
    const evaluate = async value => {
      try {
        if (await predicate(value, i) === false) return { error: new Error(`${label} returned false`) };
      } catch (error) { return { error }; }
    };
    let best = generator.sample(rng), failure = await evaluate(best), steps = 0;
    if (!failure) continue;
    shrink: while (generator.shrink && steps < maxShrinks) {
      for (const candidate of generator.shrink(best)) {
        if (steps >= maxShrinks) break;
        steps++;
        if (isDeepStrictEqual(candidate, best)) continue;
        const next = await evaluate(candidate);
        if (next) { best = candidate; failure = next; continue shrink; }
      }
      break;
    }
    const detail = inspect(best, { depth: 8, maxArrayLength: 40, maxStringLength: 300 }).slice(0, 1200);
    const cause = failure.error;
    throw Object.assign(new Error(`[PBT ${label}] OMD_PBT_SEED=${seed} iter=${i} shrinks=${steps}\nCounterexample: ${detail}\nCause: ${cause?.message ?? String(cause)}`, { cause }),
      { counterexample: best, seed, iteration: i });
  }
}
