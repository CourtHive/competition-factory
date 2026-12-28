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

it.each([
  ['with a reason', { sideStatusCodes: { 1: 'W1' } }],
  ['without one', {}],
])('lines won by the team a walkover %s was carried for take its opponent back', (_label, reason) => {
  const singles = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
  const tieFormat = { collectionDefinitions: [{ ...singles, collectionId: 'singles' }], winCriteria: { valueGoal: 2 } };
  const drawProfile: any = { drawType: DOUBLE_ELIMINATION, eventType: TEAM, drawSize: 8, tieFormat, drawId };
  mocksEngine.generateTournamentRecord({ drawProfiles: [drawProfile], nonRandom: 1, setState: true });
  const scoring = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
  tournamentEngine.attachPolicies({ policyDefinitions: scoring });
  const enter = (matchUpId: string, outcome: any, propagateExitStatus?: boolean) =>
    expect(
      tournamentEngine.setMatchUpStatus({ propagateExitStatus, matchUpId, outcome, drawId }).error,
    ).toBeUndefined();

  enter(at('Main', 1, 4).matchUpId, { winningSide: 1 });
  enter(at('Main', 1, 3).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2, ...reason }, true);
  const position = [1, 2].find((roundPosition) => at('Backdraw', 1, roundPosition).matchUpStatus === WALKOVER);
  const met = () => at('Backdraw', 1, position as number);
  const lost = met().winningSide;
  // the lines are won by the team the walkover was given against, while the next match of the main draw has begun
  const winningSide = 3 - lost;
  const { participantId } = met().sides[winningSide - 1];
  enter(met().tieMatchUps[0].matchUpId, { winningSide });
  enter(at('Main', 2, 2).tieMatchUps[2].matchUpId, { winningSide: 2 });

  const recorded = vi.spyOn(recording, 'recordWholeCall');
  enter(met().tieMatchUps[2].matchUpId, { winningSide }, true);
  expect(recorded).not.toHaveBeenCalled();
  expect(met().winningSide).toEqual(winningSide);
  expect(met().sideStatusCodes).toBeUndefined();
  const teams = at('Backdraw', 2, 1)
    .sides.concat(at('Backdraw', 2, 2).sides)
    .map((side: any) => side.participantId);
  expect(teams.filter(Boolean)).toEqual([participantId]);
});
