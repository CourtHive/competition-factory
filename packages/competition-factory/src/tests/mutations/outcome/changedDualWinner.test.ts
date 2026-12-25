import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { draw, drawId, frozenInstant, snapshot, stored } from './clearRecord';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const earlier: [string, MatchUpOutcome][] = [
  ['played win', { winningSide: 1 }],
  ['walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ['double default', { matchUpStatus: DOUBLE_DEFAULT }],
];
const later: [string, MatchUpOutcome][] = [
  ['played win', { winningSide: 2 }],
  ['default', { matchUpStatus: DEFAULTED, winningSide: 2 }],
  ['retirement', { matchUpStatus: RETIRED, winningSide: 2 }],
];
const doubleExits: [string, MatchUpOutcome][] = [
  ['double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ['double default', { matchUpStatus: DOUBLE_DEFAULT }],
];

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

function opening(position: number) {
  return defined(matchUpsOf(draw().structures?.[0])?.find((m) => m.roundNumber === 1 && m.roundPosition === position));
}

function prepare(drawType: string, participantsCount: number) {
  setClock(frozenInstant);
  const tieFormat = {
    winCriteria: { valueGoal: 2 },
    collectionDefinitions: [
      {
        matchUpFormat: 'SET3-S:6/TB7',
        collectionName: 'Singles',
        collectionId: 'singles',
        matchUpType: SINGLES,
        matchUpCount: 3,
        matchUpValue: 1,
      },
    ],
  };
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, participantsCount, eventType: TEAM, tieFormat }],
    nonRandom: 400102,
    setState: true,
  });
  expect(generated.success).toBe(true);
  engine.attachPolicies({
    policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
}

/** The dual as it stands in the draw: who sits where, with which line-up, and what each dual holds. */
function standing() {
  const matches = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  return matches
    .filter((m) => m.tieMatchUps)
    .map(({ matchUpId, matchUpStatus, winningSide, drawPositions, sides }) => ({
      sides: sides?.map((side) => [side.participantId, side.participantId && side.lineUp]),
      positions: drawPositions?.filter(Boolean) ?? [],
      matchUpStatus,
      winningSide,
      matchUpId,
    }));
}

const draws: [string, number][] = [
  [SINGLE_ELIMINATION, 8],
  [COMPASS, 8],
  [CURTIS_CONSOLATION, 8],
  [FEED_IN_CHAMPIONSHIP, 7],
  [FIRST_MATCH_LOSER_CONSOLATION, 8],
  [DOUBLE_ELIMINATION, 7],
];

/** The draw after the later result alone, and after it replaces the earlier one. */
function replaced(drawType: string, teams: number, first: MatchUpOutcome, last: MatchUpOutcome) {
  prepare(drawType, teams);
  const source = defined([2, 3].map(opening).find((m) => m.drawPositions?.length === 2 && m.matchUpStatus !== BYE));
  const write = (outcome: MatchUpOutcome) => {
    const result = engine.setMatchUpStatus({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
      matchUpId: source.matchUpId,
      propagateExitStatus: false,
      outcome: structuredClone(outcome),
      drawId,
    });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  };
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const unplayed = structuredClone(snapshot().record);
  write(last);
  const fresh = standing();

  expect(engine.setState(unplayed, false).success).toBe(true);
  write(first);
  write(last);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source.matchUpId).winningSide).toBe(last.winningSide);
  expect(standing()).toStrictEqual(fresh);
}

describe.each(draws)('the other team wins a decided dual in %s with %i of 8 teams', (drawType, teams) => {
  describe.each(earlier)('after a %s', (_earlier, first) => {
    it.each(later)('a %s leaves the draw as if it were the first result', (_later, last) => {
      replaced(drawType, teams, first, last);
    });
  });
});

describe.each(draws)('neither team wins a decided dual in %s with %i of 8 teams', (drawType, teams) => {
  describe.each(earlier.slice(0, 2))('after a %s', (_earlier, first) => {
    it.each(doubleExits)('a %s leaves the draw as if it were the first result', (_later, last) => {
      replaced(drawType, teams, first, last);
    });
  });
});
