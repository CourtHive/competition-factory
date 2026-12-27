/**
 * The length of play left, by outcome: for each way a unit of play can end, the chance it ends that way and the first
 * two moments and the minimum of its length in points. Units chain: a game's outcome decides the set's next state, a
 * set's outcome the match's. Composing them this way keeps every figure exact, so the same score always gives the same
 * projection; nothing is sampled.
 */
export type Moment = {
  /** the chance of this outcome */
  p: number;
  /** E[length; outcome]: the expected length counted only on this outcome */
  e1: number;
  /** E[length²; outcome] */
  e2: number;
  /** the fewest points this outcome can take */
  min: number;
};

export type Outcomes = Record<string, Moment>;

/** play that is over: the outcome is `label`, and no points are left */
export function settled(label: string): Outcomes {
  return { [label]: { p: 1, e1: 0, e2: 0, min: 0 } };
}

/** one point, won by side A with probability `p` */
export function point(p: number): Outcomes {
  return { A: { p, e1: p, e2: p, min: 1 }, B: { p: 1 - p, e1: 1 - p, e2: 1 - p, min: 1 } };
}

function add(into: Outcomes, label: string, moment: Moment) {
  const prior = into[label];
  if (!prior) {
    into[label] = moment;
    return;
  }
  prior.p += moment.p;
  prior.e1 += moment.e1;
  prior.e2 += moment.e2;
  prior.min = Math.min(prior.min, moment.min);
}

/**
 * A unit of play, then whatever follows its outcome. With the unit's length L and the remainder R independent given the
 * unit's outcome: E[L + R] and E[(L + R)²] add as below, and the minimum is the shortest unit-and-remainder pair.
 */
export function chain(unit: Outcomes, next: (outcome: string) => Outcomes): Outcomes {
  const result: Outcomes = {};
  for (const outcome of Object.keys(unit).sort()) {
    const u = unit[outcome];
    if (!(u.p > 0)) continue;
    const rest = next(outcome);
    for (const label of Object.keys(rest).sort()) {
      const v = rest[label];
      if (!(v.p > 0)) continue;
      add(result, label, {
        p: u.p * v.p,
        e1: u.e1 * v.p + u.p * v.e1,
        e2: u.e2 * v.p + 2 * u.e1 * v.e1 + u.p * v.e2,
        min: u.min + v.min,
      });
    }
  }
  return result;
}

/** the same play weighted over equally likely starting conditions (who serves next, when a score cannot tell) */
export function average(options: Outcomes[]): Outcomes {
  const result: Outcomes = {};
  const weight = 1 / options.length;
  for (const option of options) {
    for (const label of Object.keys(option).sort()) {
      const m = option[label];
      add(result, label, { p: m.p * weight, e1: m.e1 * weight, e2: m.e2 * weight, min: m.min });
    }
  }
  return result;
}

export type Summary = { mean: number; sd: number; min: number };

/** the length over every outcome */
export function summarize(outcomes: Outcomes): Summary {
  let p = 0;
  let e1 = 0;
  let e2 = 0;
  let min = Infinity;
  for (const label of Object.keys(outcomes)) {
    const m = outcomes[label];
    if (!(m.p > 0)) continue;
    p += m.p;
    e1 += m.e1;
    e2 += m.e2;
    min = Math.min(min, m.min);
  }
  const mean = p ? e1 / p : 0;
  const variance = p ? Math.max(0, e2 / p - mean * mean) : 0;
  return { mean, sd: Math.sqrt(variance), min: Number.isFinite(min) ? min : 0 };
}

/** the length given one outcome: its mean and spread, for a caller that needs time by result */
export function given(outcomes: Outcomes, label: string): Summary & { p: number } {
  const m = outcomes[label];
  if (!m || !(m.p > 0)) return { p: 0, mean: 0, sd: 0, min: 0 };
  const mean = m.e1 / m.p;
  return { p: m.p, mean, sd: Math.sqrt(Math.max(0, m.e2 / m.p - mean * mean)), min: m.min };
}
