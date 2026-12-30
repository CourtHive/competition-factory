import { kinds, level, manualScoring, otherTeam, start, step, submitOffers, teams, won } from './teamOfferWalk';
import { stored } from '@Tests/mutations/outcome/clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants and types
import {
  COMPASS,
  FIRST_ROUND_LOSER_CONSOLATION,
  MAIN,
  CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  CANCELLED,
  TO_BE_PLAYED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  engine.reset();
});

const decision = (o: MatchUpOutcome) => o.score && 'overtime' in o.score;
const at = (roundNumber: number, roundPosition: number, stage = MAIN) =>
  defined(teams().find((m) => m.stage === stage && m.roundNumber === roundNumber && m.roundPosition === roundPosition));

function tied({ manual = false, carry = false } = {}) {
  const first = start(carry ? FIRST_ROUND_LOSER_CONSOLATION : SINGLE_ELIMINATION, {
    size: carry ? 8 : 4,
    manual,
    attach: true,
    format: level,
    carry,
  });
  const lines = defined(first.tieMatchUps);
  step(lines[0], won);
  const offered = step(lines[1], { winningSide: 2 })(first);
  return { first, offered };
}

it.each([WALKOVER, DOUBLE_WALKOVER, CANCELLED])('does not offer a decision after %s removes the tally', (status) => {
  const { first, offered } = tied();
  expect(stored(first.matchUpId).score?.sets?.[0]).toMatchObject({ side1Score: 1, side2Score: 1 });
  expect(offered.filter(decision)).toHaveLength(2);
  const exit: MatchUpOutcome =
    status === DOUBLE_WALKOVER
      ? { matchUpStatus: DOUBLE_WALKOVER }
      : defined(offered.find((o) => o.matchUpStatus === status));
  const next = step(first, exit)(first);
  expect(stored(first.matchUpId).score?.sets?.[0]).toBeUndefined();
  expect(next.filter(decision)).toEqual([]);
});

it('needs a stored tally when manually scored lines finish level', () => {
  const { first, offered } = tied({ manual: true });
  expect(stored(first.matchUpId).score?.sets?.[0]).toBeUndefined();
  expect(offered.filter(decision)).toEqual([]);
});

it('keeps the entered result beyond a carried default when the lines are level', () => {
  const { first, offered } = tied({ carry: true });
  const exit = defined(offered.find((o) => o.matchUpStatus === DEFAULTED && o.winningSide === 1));
  const before = step(first, exit)(first);
  expect(before.filter(decision)).toEqual([]);
  const retire = { matchUpStatus: RETIRED, winningSide: 1 } as const;
  for (const position of [2, 3, 4]) step(at(1, position), retire);
  step(at(1, 2, CONSOLATION), retire);
  const final = at(2, 1, CONSOLATION);
  const after = step(defined(final.tieMatchUps?.[0]), won)(first);
  expect.soft(after.filter(decision)).toEqual([]);
  expect(
    engine.attachPolicies({ allowReplacement: true, policyDefinitions: { scoring: { propagateExitStatus: false } } })
      .success,
  ).toBe(true);
  expect(submitOffers([first])[0].filter(decision)).toEqual([]);
});

it('keeps a declared winner when changing a line would take away a carried award', () => {
  const first = start(COMPASS, { seed: 105, attach: true, format: level, carry: true, retirements: true });
  const [one, two] = defined(first.tieMatchUps);
  step(one, won);
  const offered = step(two, { winningSide: 2 })(first);
  const declare = defined(offered.find((o) => decision(o) && o.winningSide === 1));
  const before = step(first, declare)(one);
  const after = step(otherTeam(first), { matchUpStatus: RETIRED, winningSide: 1 })(one);
  for (const matchUpStatus of [WALKOVER, DEFAULTED]) {
    const flip = { matchUpStatus, winningSide: 2 };
    expect(before).toContainEqual(flip);
    expect(after).not.toContainEqual(flip);
    expect(after).not.toContainEqual({ matchUpStatus, winningSide: 1 });
  }
});

const clear = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } } as const;

for (const [index, kind] of kinds.entries()) {
  const seed = 81 + index;
  it(`${kind} with singles and doubles decided externally after a level finish`, () => {
    const first = start(kind, { seed: seed + 20, attach: true, format: level, carry: true, retirements: true });
    const lines = defined(first.tieMatchUps);
    step(lines[0], won);
    const levelOffers = step(lines[1], { winningSide: 2 });
    const decisions = levelOffers(first).filter(decision);
    expect(decisions.map((o) => o.winningSide)).toEqual([1, 2]);
    const afterDecision = step(first, decisions[index % 2]);
    const after = afterDecision(first);
    expect(after.filter(decision).map((o) => o.winningSide)).toEqual([decisions[index % 2].winningSide === 1 ? 2 : 1]);
    expect(after.some((o) => o.matchUpStatus === TO_BE_PLAYED)).toBe(true);
    expect(after).toHaveLength(2);
    const other = otherTeam(first);
    step(other, { matchUpStatus: RETIRED, winningSide: 1 });
    step(other, clear);
    manualScoring(other);
    step(other, won);
  });
  it(`${kind} with the lines level under manual scoring`, () => {
    const first = start(kind, { seed: seed + 30, attach: true, format: level, manual: true });
    const lines = defined(first.tieMatchUps);
    step(lines[0], won);
    expect(step(lines[1], { winningSide: 2 })(first).filter(decision)).toEqual([]);
  });
}
