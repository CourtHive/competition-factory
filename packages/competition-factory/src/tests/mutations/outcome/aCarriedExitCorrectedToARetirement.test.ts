import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants
import { COMPLETED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

const drawId = 'draw';
const at = (structureName: string, roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.structureName === structureName &&
        matchUp.roundPosition === roundPosition &&
        matchUp.roundNumber === roundNumber,
    );
const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-2 6-2', winningSide }).outcome;
const send = (matchUp: any, outcome: any, params = {}) =>
  tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, outcome, drawId, ...params });
const enter = (matchUp: any, outcome: any, params = {}) => expect(send(matchUp, outcome, params).error).toBeUndefined();

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([SINGLES, DOUBLES])(
  '%s: a carried walkover is not corrected to a retirement while the player it advanced has an entered result',
  (eventType) => {
    const drawProfiles = [{ drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8, eventType, drawId }];
    mocksEngine.generateTournamentRecord({ nonRandom: 1, setState: true, drawProfiles });
    for (const position of [1, 3, 4]) enter(at('Main', 1, position), scored(1));
    // the loser of Main 1/2 arrives with the walkover, and the loser of Main 1/1 goes on without playing
    enter(at('Main', 1, 2), { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
    expect(at('Consolation', 1, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    enter(at('Consolation', 1, 2), scored(1));
    enter(at('Consolation', 2, 1), scored(2));

    const recorded = vi.spyOn(recording, 'recordWholeCall');
    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
    // a retired player plays on: the flag is left out, and the consolation match would have to be played after all
    const retirement = { ...scored(1), matchUpStatus: RETIRED };
    const refused = send(at('Main', 1, 2), retirement);
    expect(refused.error?.code).toEqual('ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME');
    expect(refused.context.blockingMatchUpId).toEqual(at('Consolation', 2, 1).matchUpId);
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
    expect(recorded).not.toHaveBeenCalled();

    // once the later result is cleared the correction goes through, and the two losers meet
    enter(at('Consolation', 2, 1), { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } });
    enter(at('Main', 1, 2), retirement);
    expect(at('Main', 1, 2)).toMatchObject({ matchUpStatus: RETIRED, winningSide: 1 });
    const met = at('Consolation', 1, 1);
    expect(met.matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(met.sides.filter((side: any) => side.participantId)).toHaveLength(2);
    expect(at('Consolation', 1, 2).matchUpStatus).toEqual(COMPLETED);
  },
);
