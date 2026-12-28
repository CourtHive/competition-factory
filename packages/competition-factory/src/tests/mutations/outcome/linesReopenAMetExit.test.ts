import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'draw';
afterEach(() => {
  vi.restoreAllMocks();
});

const at = (structureName: string, roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.structureName === structureName &&
        matchUp.roundPosition === roundPosition &&
        matchUp.roundNumber === roundNumber &&
        !matchUp.matchUpTieId,
    );

it('a line played where two carried walkovers met takes back the award they had sent on', () => {
  const singles = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
  const tieFormat = { collectionDefinitions: [{ ...singles, collectionId: 'singles' }], winCriteria: { valueGoal: 2 } };
  const drawProfile: any = { drawType: DOUBLE_ELIMINATION, eventType: TEAM, drawSize: 8, tieFormat, drawId };
  mocksEngine.generateTournamentRecord({ drawProfiles: [drawProfile], nonRandom: 1, setState: true });
  tournamentEngine.attachPolicies({
    policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
  });
  const enter = (matchUpId: string, outcome: any) => {
    const result = tournamentEngine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
    expect(result.error).toBeUndefined();
  };
  for (const position of [1, 2])
    enter(at('Main', 1, position).matchUpId, { sideStatusCodes: { 2: 'W1' }, matchUpStatus: WALKOVER, winningSide: 1 });
  // the loser of the next round waits where the winner of their meeting would come
  for (const position of [3, 4]) enter(at('Main', 1, position).matchUpId, { winningSide: 1 });
  enter(at('Main', 2, 2).matchUpId, { winningSide: 1 });
  // and another match has begun
  enter(at('Main', 2, 1).tieMatchUps[0].matchUpId, { winningSide: 1 });
  const met = [1, 2].map((position) => at('Backdraw', 1, position)).find((m) => m.matchUpStatus === DOUBLE_WALKOVER);
  const next = () => at('Backdraw', 2, met.roundPosition);
  expect(next().matchUpStatus).toEqual(WALKOVER);
  const { participantId } = next().sides.find((side: any) => side.participantId);
  expect(next().winningSide).toBeDefined();

  const recorded = vi.spyOn(recording, 'recordWholeCall');
  enter(met.tieMatchUps[1].matchUpId, { winningSide: 2 });
  expect(recorded).not.toHaveBeenCalled();

  const played = at('Backdraw', 1, met.roundPosition);
  expect(played.winningSide).toBeUndefined();
  expect(played.matchUpStatus).not.toEqual(DOUBLE_WALKOVER);
  expect(played.sideExitProvenance).toBeUndefined();
  expect(played.score.scoreStringSide1).toEqual('0-1');
  expect(next().matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(next().winningSide).toBeUndefined();
  expect(next().sideExitProvenance).toBeUndefined();
  expect(next().sides.map((side: any) => side.participantId)).toContain(participantId);
});
