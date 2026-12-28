import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// constants
import {
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER, IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  CANNOT_CHANGE_OUTCOME,
  DRAW_POSITION_OCCUPIED,
  INVALID_VALUES,
  type ErrorType,
} from '@Constants/errorConditionConstants';

const drawId = 'draw';
const policyDefinitions = { progression: { doubleExitPropagateBye: false } };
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
const send = (matchUpId: string, outcome: any, params = {}) =>
  tournamentEngine.setMatchUpStatus({ policyDefinitions, matchUpId, outcome, drawId, ...params });
const enter = (matchUpId: string, outcome: any, params = {}) =>
  expect(send(matchUpId, outcome, params).error).toBeUndefined();

function generate(drawType: string, profile: any = {}, nonRandom = 1) {
  const singles = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
  const tieFormat = { collectionDefinitions: [{ ...singles, collectionId: 'singles' }], winCriteria: { valueGoal: 2 } };
  const drawProfiles: any[] = [{ eventType: TEAM, drawSize: 8, tieFormat, drawType, drawId, ...profile }];
  mocksEngine.generateTournamentRecord({ setState: true, drawProfiles, nonRandom });
  const scoring = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
  tournamentEngine.attachPolicies({ policyDefinitions: scoring });
}

let recorded: any;
beforeEach(() => {
  recorded = vi.spyOn(recording, 'recordWholeCall');
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** the call is refused, by the planner itself, and leaves the record as it was */
function expectRefused(error: ErrorType, call: () => any) {
  const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
  expect(call().error).toMatchObject({ code: error.code });
  expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
  expect(recorded).not.toHaveBeenCalled();
}

it('refuses a line that decides a match called a double walkover once its loser has no place left', () => {
  generate(FIRST_MATCH_LOSER_CONSOLATION);
  const { matchUpId, tieMatchUps } = at('Main', 1, 4);
  enter(matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, { propagateExitStatus: true });
  // one place of the consolation match is closed by hand, and the loser of the other match takes the last
  const { structureId } = at('Consolation', 1, 2);
  expect(tournamentEngine.assignDrawPositionBye({ drawPosition: 6, structureId, drawId }).success).toEqual(true);
  enter(tieMatchUps[0].matchUpId, { winningSide: 1 });
  enter(at('Main', 1, 3).matchUpId, { winningSide: 2 }, { propagateExitStatus: false });
  recorded.mockClear();
  expectRefused(DRAW_POSITION_OCCUPIED, () => send(tieMatchUps[1].matchUpId, { winningSide: 1 }));
});

it('refuses to carry a walkover over a line two teams have played', () => {
  generate(FEED_IN_CHAMPIONSHIP_TO_SF);
  const walkover = { matchUpStatus: WALKOVER, winningSide: 2 };
  enter(at('Main', 1, 3).matchUpId, { winningSide: 1 });
  enter(at('Main', 1, 4).matchUpId, walkover, { propagateExitStatus: false });
  const met = at('Consolation', 1, 2);
  enter(met.tieMatchUps[0].matchUpId, { winningSide: 1 });
  expect(at('Consolation', 1, 2).matchUpStatus).toEqual(IN_PROGRESS);
  expectRefused(CANNOT_CHANGE_OUTCOME, () => send(at('Main', 1, 4).matchUpId, walkover, { propagateExitStatus: true }));
});

it('refuses to carry a default of a team into a place closed by hand', () => {
  generate(DOUBLE_ELIMINATION, { participantsCount: 6 }, 91000857);
  const carried = { propagateExitStatus: true };
  enter(at('Main', 1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, carried);
  const { structureId } = at('Backdraw', 1, 1);
  expect(tournamentEngine.assignDrawPositionBye({ drawPosition: 2, structureId, drawId }).success).toEqual(true);
  recorded.mockClear();
  const defaulted = { matchUpStatus: DEFAULTED, winningSide: 2 };
  let refused: any;
  expectRefused(INVALID_VALUES, () => (refused = send(at('Main', 2, 1).matchUpId, defaulted, carried)));
  expect(refused.info).toMatch(/hand-placed BYE at draw position 2 blocks the losing team/);
});
