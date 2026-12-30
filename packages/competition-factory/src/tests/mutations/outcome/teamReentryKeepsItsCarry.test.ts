import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { describe, expect, it } from 'vitest';
import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION, COMPASS } from '@Constants/drawDefinitionConstants';
import { DOUBLE_WALKOVER, DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'team-reentry-keeps-its-carry';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const first = (roundPosition: number) =>
  defined(duals().find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === roundPosition));
/** where the loser's exit is recorded, outside the main draw */
const carried = (sourceMatchUpId: string) =>
  duals()
    .filter((matchUp) => matchUp.stage !== 'MAIN' && exitCarriedFrom({ sourceMatchUpId, matchUp }))
    .map((m) => [m.structureName, m.roundNumber, m.roundPosition]);

describe.each([FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION, COMPASS])('%s', (drawType) => {
  function generate() {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
  }

  it('protects a played team line when the same exit is entered with propagation on', () => {
    generate();
    const { matchUpId } = first(1);
    const outcome = { matchUpStatus: WALKOVER, winningSide: 1 };
    const send = (id: string) =>
      engine.setMatchUpStatus({ drawId, matchUpId: id, outcome, propagateExitStatus: false });
    expect(send(matchUpId).success).toBe(true);
    expect(send(first(2).matchUpId).success).toBe(true);
    const receiver = defined(
      duals().find((m) => m.stage !== 'MAIN' && m.sides?.filter((side) => side.participantId).length === 2),
    );
    const line = defined(receiver.tieMatchUps?.[0]);
    expect(engine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
      true,
    );
    const before = structuredClone(storedRecord());
    const response = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true });
    expect(response).toMatchObject({
      error: CANNOT_CHANGE_OUTCOME,
      context: { blockingMatchUpId: receiver.matchUpId },
    });
    expect(storedRecord()).toStrictEqual(before);
  });

  // the double walkover beside it leaves a BYE where this match's loser goes
  it.each([
    ['with an opponent still to come', undefined],
    ['past a BYE', { matchUpStatus: DOUBLE_WALKOVER }],
  ] as [string, MatchUpOutcome | undefined][])('a walkover carried %s', (_name, beside) => {
    generate();
    const { matchUpId } = first(1);
    const enter = (id: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) => {
      const flag = propagateExitStatus === undefined ? {} : { propagateExitStatus };
      expect(engine.setMatchUpStatus({ matchUpId: id, outcome, drawId, ...flag }).success).toBe(true);
    };
    if (beside) enter(first(2).matchUpId, beside);
    enter(matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
    const standing = carried(matchUpId);
    expect(standing.length).toBeGreaterThan(0);

    // entered again without the flag, it stays carried
    enter(matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    expect(carried(matchUpId)).toEqual(standing);
    // so does the change to a default, which only names the exit
    enter(matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, true);
    expect(carried(matchUpId)).toEqual(standing);
    // a literal false withdraws it
    enter(matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, false);
    expect(carried(matchUpId)).toEqual([]);
    enter(matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, true);
    expect(carried(matchUpId)).toEqual(standing);
  });
});
