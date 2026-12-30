import { enterManualWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { snapshot, frozenInstant } from './clearRecord';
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
function start(propagateExitStatus: boolean) {
  const singles = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
  const tieFormat = { collectionDefinitions: [{ ...singles, collectionId: 'singles' }], winCriteria: { valueGoal: 2 } };
  const drawProfile = { drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 6, eventType: TEAM, drawSize: 8 };
  const drawProfiles: any[] = [{ ...drawProfile, tieFormat, drawId }];
  mocksEngine.generateTournamentRecord({ nonRandom: 103000879, setState: true, drawProfiles });
  const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
  tournamentEngine.attachPolicies({ policyDefinitions });
  const carried = { propagateExitStatus: true };
  enter(at('Main', 1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus });
  enter(at('Main', 2, 1).matchUpId, { matchUpStatus: RETIRED, winningSide: 1 }, carried);
}
beforeEach(() => {
  vi.setSystemTime(new Date(frozenInstant));
  recorded = vi.spyOn(recording, 'recordWholeCall');
  start(true);
  expect(met()).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(passed().some((matchUp) => matchUp.sideExitProvenance)).toEqual(true);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each([1, 2])('lines won by side %s keep the walkover and its receipts past the BYE', (side) => {
  const receipts = () => [met(), ...passed()].map((m) => m.sideExitProvenance);
  const before = structuredClone(receipts());
  for (const line of [0, 1]) {
    enter(met().tieMatchUps[line].matchUpId, { winningSide: side });
    expect(met().tieMatchUps[line].winningSide).toBe(side);
    expect(met()).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    expect(receipts()).toStrictEqual(before);
  }
  enter(at('Main', 1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: false });
  expect(met()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: side });
  expect(met().sideExitProvenance).toBeUndefined();
  expect(met().tieMatchUps.map((m: any) => m.winningSide)).toEqual([side, side, undefined]);
  const settled = snapshot().record;
  start(false);
  for (const line of [0, 1]) enter(met().tieMatchUps[line].matchUpId, { winningSide: side });
  expect(settled).toStrictEqual(snapshot().record);
  expect(recorded).not.toHaveBeenCalled();
});

it('a winner named over those lines needs manual scoring', () => {
  for (const line of [0, 1]) enter(met().tieMatchUps[line].matchUpId, { winningSide: 1 });
  enter(at('Main', 1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: false });
  expect(enterManualWinner({ drawId, matchUpId: met().matchUpId, outcome: { winningSide: 2 } }).success).toBe(true);
  expect(met()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  expect(met().sideExitProvenance).toBeUndefined();
  expect(recorded).not.toHaveBeenCalled();
});
