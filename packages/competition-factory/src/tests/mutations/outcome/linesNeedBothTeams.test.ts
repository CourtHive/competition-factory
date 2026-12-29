import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

/**
 * A line can be scored before its players are named, where the policy allows it, but not played before both teams are
 * there. A walkover or a default is not play, and needs one team only.
 */
const drawId = 'lines-need-both-teams';
const tieFormat = {
  collectionDefinitions: [
    {
      matchUpFormat: 'SET3-S:6/TB7',
      collectionName: 'Singles',
      collectionId: 'singles',
      matchUpType: 'SINGLES',
      matchUpCount: 3,
      matchUpValue: 1,
    },
  ],
  winCriteria: { valueGoal: 2 },
};
const dual = (roundNumber: number, roundPosition: number) =>
  defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find((m) => m.tieMatchUps && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );
const line = (roundNumber: number, roundPosition: number) =>
  defined(dual(roundNumber, roundPosition).tieMatchUps?.[0]).matchUpId;
const enter = (matchUpId: string, outcome: MatchUpOutcome) => playFixtureResult({ matchUpId, outcome, drawId });

const games = mocks.generateOutcomeFromScoreString({ scoreString: '6-1', winningSide: undefined }).outcome;
const played: [string, MatchUpOutcome][] = [
  ['a win for the first side', { winningSide: 1 }],
  ['a win for the second side', { winningSide: 2 }],
  ['a retirement', { matchUpStatus: RETIRED, winningSide: 1 }],
  ['games without a winner', { score: games.score }],
];

describe.each([false, true])('requireParticipantsForScoring %s', (requireParticipantsForScoring) => {
  const generate = () => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, drawType: SINGLE_ELIMINATION, drawId, eventType: TEAM, tieFormat } as any],
      nonRandom: 1,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring } } });
  };

  it.each(played)('%s is refused with no team or one team there', (_name, outcome) => {
    generate();
    generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true } as any);
    for (const teams of [0, 1]) {
      if (teams) expect(enter(dual(1, 1).matchUpId, { winningSide: 1 }).success).toBe(true);
      expect(dual(2, 1).sides?.filter((side) => side.participantId)).toHaveLength(teams);
      const before = canonicalJson(getTournamentRecords());
      expect(enter(line(2, 1), outcome).error).toBeDefined();
      if (teams && !requireParticipantsForScoring)
        expect(enter(line(2, 1), outcome).error).toEqual(MISSING_ASSIGNMENTS);
      expect(canonicalJson(getTournamentRecords())).toEqual(before);
    }
  });

  it.each(
    ([WALKOVER, DEFAULTED] as const).flatMap((matchUpStatus) => [1, 2].map((side) => [matchUpStatus, side] as const)),
  )('a %s on a line is not play: one team is enough, whichever side wins (%s)', (matchUpStatus, winningSide) => {
    generate();
    generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true } as any);
    expect(enter(dual(1, 1).matchUpId, { winningSide: 1 }).success).toBe(true);
    expect(dual(2, 1).sides?.filter((side) => side.participantId)).toHaveLength(1);
    expect(enter(line(2, 1), { matchUpStatus, winningSide }).success).toBe(true);
    expect(dual(2, 1).tieMatchUps?.[0]).toMatchObject({ matchUpStatus, winningSide });
  });

  it('both teams there and nobody named for the line: accepted only where players are not required', () => {
    generate();
    const result = enter(line(1, 1), { winningSide: 1 });
    expect(!!result.success).toBe(!requireParticipantsForScoring);
    if (requireParticipantsForScoring) expect(result.error).toEqual(MISSING_ASSIGNMENTS);
  });
});
