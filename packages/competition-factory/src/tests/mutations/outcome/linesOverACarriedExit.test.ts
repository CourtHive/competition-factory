import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// constants
import { BYE, COMPLETED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'draw';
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
const enter = (matchUpId: string, outcome: any, params = {}) => {
  const result = tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId, ...params });
  expect(result.error).toBeUndefined();
};
const met = () => at('Consolation', 2, 1);
const passed = () => [1, 2].map((position) => at('Consolation', 1, position)).filter((m) => m.matchUpStatus === BYE);

let recorded: any;
/** A walkover is carried to the consolation, past a BYE, and decides the match there for side 1. */
beforeEach(() => {
  const singles = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
  const tieFormat = { collectionDefinitions: [{ ...singles, collectionId: 'singles' }], winCriteria: { valueGoal: 2 } };
  const drawProfile = { drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 6, eventType: TEAM, drawSize: 8 };
  const drawProfiles: any[] = [{ ...drawProfile, tieFormat, drawId }];
  mocksEngine.generateTournamentRecord({ nonRandom: 103000879, setState: true, drawProfiles });
  const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
  tournamentEngine.attachPolicies({ policyDefinitions });
  recorded = vi.spyOn(recording, 'recordWholeCall');
  const carried = { propagateExitStatus: true };
  enter(at('Main', 1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, carried);
  enter(at('Main', 2, 1).matchUpId, { matchUpStatus: RETIRED, winningSide: 1 }, carried);
  expect(met()).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(passed().some((matchUp) => matchUp.sideExitProvenance)).toEqual(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it.each([1, 2])('lines won by side %s take the walkover back, also from the BYE it had passed', (side) => {
  for (const line of [0, 1]) enter(met().tieMatchUps[line].matchUpId, { winningSide: side });
  expect(met()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: side });
  expect(met().sideExitProvenance).toBeUndefined();
  expect(passed().filter((matchUp) => matchUp.sideExitProvenance)).toEqual([]);
  expect(recorded).not.toHaveBeenCalled();
});

it('a winner named over those lines is stored as it was named', () => {
  for (const line of [0, 1]) enter(met().tieMatchUps[line].matchUpId, { winningSide: 1 });
  enter(met().matchUpId, { winningSide: 2 });
  expect(met()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  expect(met().sideExitProvenance).toBeUndefined();
  expect(recorded).not.toHaveBeenCalled();
});
