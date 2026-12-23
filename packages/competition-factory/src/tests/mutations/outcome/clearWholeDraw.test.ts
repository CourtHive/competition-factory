import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { attemptClear, draw, drawId, snapshot, stored } from './clearRecord';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import type { MockDrawProfile } from '@Types/mocksTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { DOUBLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  AD_HOC,
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  AWAITING_RESULT,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const games = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
const win: MatchUpOutcome = {
  matchUpStatus: COMPLETED,
  winningSide: 1,
  score: { sets: [1, 2].map((setNumber) => ({ setNumber, side1Score: 6, side2Score: 3, winningSide: 1 })) },
};
const mixed: MatchUpOutcome[] = [
  { matchUpStatus: WALKOVER, winningSide: 1 },
  win,
  { matchUpStatus: DEFAULTED, winningSide: 2 },
  { matchUpStatus: RETIRED, winningSide: 2, score: games },
  win,
  { matchUpStatus: DOUBLE_WALKOVER },
  { matchUpStatus: DOUBLE_DEFAULT },
];
const profiles: [string, MockDrawProfile][] = [
  [COMPASS, { drawType: COMPASS }],
  [OLYMPIC, { drawType: OLYMPIC }],
  [FIRST_MATCH_LOSER_CONSOLATION, { drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 13 }],
  [FIRST_ROUND_LOSER_CONSOLATION, { drawType: FIRST_ROUND_LOSER_CONSOLATION }],
  [CURTIS_CONSOLATION, { drawType: CURTIS_CONSOLATION }],
  [FEED_IN_CHAMPIONSHIP, { drawType: FEED_IN_CHAMPIONSHIP, participantsCount: 13 }],
  [SINGLE_ELIMINATION, { drawType: SINGLE_ELIMINATION }],
  [DOUBLE_ELIMINATION, { drawType: DOUBLE_ELIMINATION }],
  [ROUND_ROBIN, { drawType: ROUND_ROBIN, drawSize: 4 }],
  [AD_HOC, { drawType: AD_HOC, automated: true, roundsCount: 1, drawSize: 8 }],
  [TEAM, { eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO'), drawSize: 4 }],
  [
    'qualifying',
    {
      drawSize: 32,
      qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] }],
    },
  ],
];

afterEach(() => {
  engine.reset();
  setClock();
});

function prepare(profile: MockDrawProfile) {
  setClock('2026-05-01T12:00:00.000Z');
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 16, ...profile }],
    policyDefinitions: {
      [POLICY_TYPE_PROGRESSION]: {
        doubleExitPropagateBye: false,
        autoPlaceQualifiers: true,
        autoRemoveQualifiers: true,
      },
    },
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success, JSON.stringify(generated.error)).toBe(true);
  if (profile.eventType === TEAM) {
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  }
}

function fill(outcomes: MatchUpOutcome[], propagateExitStatus: boolean, lines: boolean) {
  const entered = new Set<string>();
  for (;;) {
    const matches = defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
    const next = matches.find(
      (m) =>
        m.readyToScore &&
        !m.winningSide &&
        m.matchUpStatus === TO_BE_PLAYED &&
        !!m.collectionId === lines &&
        !entered.has(m.matchUpId),
    );
    if (!next) break;
    const { matchUpId } = next;
    const outcome = structuredClone(outcomes[entered.size % outcomes.length]);
    if (lines && next.matchUpType === DOUBLES) {
      outcome.score = { sets: [{ setNumber: 1, side1Score: 8, side2Score: 3, winningSide: 1 }] };
    }
    const result = engine.setMatchUpStatus({ drawId, matchUpId, propagateExitStatus, outcome });
    expect(result.success, JSON.stringify({ matchUpId, outcome, error: result.error })).toBe(true);
    expect(stored(matchUpId).matchUpStatus).toBe(outcome.matchUpStatus);
    entered.add(matchUpId);
  }
  expect(entered.size).toBeGreaterThanOrEqual(outcomes.length);
  return entered;
}

/** A downstream result can block a source. Keep the refused sources for the next pass.
 * A refusal must leave even the ordering stamps alone. An award that nobody entered
 * has to disappear with its source, without a call to clear the award itself. */
function empty(entered: Set<string>, propagateExitStatus: boolean, lastFirst: boolean) {
  while (entered.size) {
    const pending = [...entered];
    if (lastFirst) pending.reverse();
    const blocked = new Map<string, unknown>();
    for (const id of pending) {
      const result = attemptClear(id, propagateExitStatus);
      if (result.error) blocked.set(id, result.error);
      else {
        expect(result.success).toBe(true);
        entered.delete(id);
      }
    }
    expect(entered.size, JSON.stringify([...blocked])).toBeLessThan(pending.length);
  }
}

describe.each(profiles)('clear a whole %s draw', (label, profile) => {
  it.each([false, true])('returns to the original record, propagateExitStatus %s', (propagate) => {
    prepare(profile);
    const before = snapshot();
    const useExits = propagate && ![TEAM, ROUND_ROBIN, AD_HOC, 'qualifying'].includes(label);
    const entered = fill(useExits ? mixed : [win], propagate, label === TEAM);
    empty(entered, propagate, !propagate);
    expect(snapshot().record).toStrictEqual(before.record);
  });
});

it('clears a partial draw with play in progress and a result awaited', () => {
  prepare({ drawSize: 4 });
  const before = snapshot();
  const entered = fill([{ matchUpStatus: IN_PROGRESS, score: games }, { matchUpStatus: AWAITING_RESULT }], true, false);
  empty(entered, true, false);
  expect(snapshot().record).toStrictEqual(before.record);
});

it('clears a decided TEAM dual one rubber at a time, including the dead rubber', () => {
  prepare({ eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO'), drawSize: 2 });
  const before = snapshot();
  const dual = defined(matchUpsOf(draw().structures?.[0])?.[0]);
  const ids = defined(dual.tieMatchUps).map((line) => line.matchUpId);
  expect(ids).toHaveLength(3);
  for (const [index, matchUpId] of ids.entries()) {
    const outcome: MatchUpOutcome =
      index < 2 ? { matchUpStatus: WALKOVER, winningSide: 1 } : { matchUpStatus: DEAD_RUBBER };
    const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
    expect(stored(matchUpId).matchUpStatus).toBe(outcome.matchUpStatus);
    if (index === 1) expect(stored(dual.matchUpId).winningSide).toBe(1);
  }
  empty(new Set(ids), false, true);
  expect(snapshot().record).toStrictEqual(before.record);
});
