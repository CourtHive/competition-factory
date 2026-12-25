import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_WALKOVER, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'carried-team-exits';
const walkover: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };

afterEach(() => vi.restoreAllMocks());

function prepare(drawType: string) {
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
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, eventType: TEAM, tieFormat }],
    nonRandom: 400105,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
}

const at = (structureName: string, roundNumber: number, roundPosition: number) =>
  defined(
    (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find(
      (m) =>
        m.tieMatchUps &&
        m.structureName === structureName &&
        m.roundNumber === roundNumber &&
        m.roundPosition === roundPosition,
    ),
  );

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const carries = propagateExitStatus === undefined ? {} : { propagateExitStatus };
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome), ...carries });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

describe.each([COMPASS, OLYMPIC])('team exits carried to the West in %s', (drawType) => {
  it('sets both aside when the match they made a double walkover is played', () => {
    prepare(drawType);
    enter(at('East', 1, 1).matchUpId, walkover, true);
    enter(at('East', 1, 2).matchUpId, walkover, true);
    const met = at('West', 1, 1);
    expect(met.matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(at('West', 2, 1).matchUpStatus).toBe(WALKOVER);

    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(defined(met.tieMatchUps)[0].matchUpId, { winningSide: 2 });
    expect(recorder).not.toHaveBeenCalled();
    const played = at('West', 1, 1);
    expect(played.matchUpStatus).toBe(IN_PROGRESS);
    expect(played.score?.scoreStringSide1).toBe('0-1');
    expect(played.sideExitProvenance).toBeUndefined();
    expect(at('West', 2, 1).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(at('West', 2, 1).sideExitProvenance).toBeUndefined();
    for (const position of [1, 2]) expect(at('East', 1, position).matchUpStatus).toBe(WALKOVER);
  });

  it('takes one back when the same walkover is entered again without carrying it', () => {
    prepare(drawType);
    const source = at('East', 1, 1).matchUpId;
    enter(source, walkover, true);
    enter(at('East', 1, 2).matchUpId, { winningSide: 1 });
    const loser = at('West', 1, 1);
    expect(loser.matchUpStatus).toBe(WALKOVER);
    expect(loser.winningSide).toBe(2);

    enter(source, walkover, false);
    const open = at('West', 1, 1);
    expect(open.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(open.winningSide).toBeUndefined();
    expect(open.sides?.map((side) => side.participantId)).toEqual(loser.sides?.map((side) => side.participantId));

    enter(source, walkover, true);
    expect(at('West', 1, 1).winningSide).toBe(2);
    // without a word about carrying, it stays as it was decided
    enter(source, walkover);
    expect(at('West', 1, 1).winningSide).toBe(2);
  });
});
