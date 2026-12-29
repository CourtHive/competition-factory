import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { getTeamLineUp } from '@Query/drawDefinition/getTeamLineUp';

import { describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/matchUpTypes';

/**
 * A LINE GIVEN A WINNER UNDER A DUAL THAT HOLDS NO DRAWPOSITIONS IS REFUSED BEFORE THE FIRST WRITE (§ 2 row 24; walk
 * 2026-11-20). The dual holds only a pending produced DEFAULTED, from a double default, and its other feeder has been
 * cleared, so there is nobody for the dual to direct:
 *
 *  - a line that DECIDES the dual (TEAM SINGLE_ELIMINATION 4, DOMINANT_DUO): v1 tallied the dual COMPLETED 2-0 and then
 *    returned `ERR_MISSING_DRAW_POSITIONS` from `directParticipants` over that write;
 *  - a CORRECTED line (TEAM SINGLE_ELIMINATION 8, USTA_COLLEGE: a line won before both teams were taken back out, given
 *    a WALKOVER to the other side): v1 refused from `removeDirectedParticipants`, before writing. A clear of its dual
 *    now clears the line too (`clearingADualClearsItsLines`), so the won line is a record 7.x wrote, planted here.
 *
 * v2 planned neither refusal, so `differential` raised "v1 ERR_MISSING_DRAW_POSITIONS, v2 ok". Both now ask
 * `lineDirectsUnfedDual` before anything is written, and the record is left as it was.
 *
 * Each line named players there only through the lineUps the departed teams had left on the dual's sides. A team taken
 * back out now takes its lineUp with it (`aDepartingTeamTakesItsLineUp`), so the line names nobody and is refused as a
 * result for nobody (`INVALID_MATCHUP_STATUS`), before any write. A record written by 7.x still holds those lineUps;
 * a side holding no team shows none (`aSideWithNoTeamShowsNoLineUp`), so it is refused the same way.
 */

const won = (winningSide: number) => generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;

function teamDraw(drawSize: number, tieFormatName: string) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'd', drawSize, eventType: TEAM, tieFormat: resolveTieFormat(tieFormatName) }],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
}

const dual = (roundNumber: number, roundPosition: number) =>
  tournamentEngine
    .allDrawMatchUps({ drawId: 'd', inContext: true, matchUpFilters: { matchUpTypes: [TEAM] } })
    .matchUps.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);

/** the dual's sides as stored, to plant again as a 7.x record kept them */
const storedSides = (matchUpId: string) =>
  structuredClone(
    tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: false }).matchUps.find((m) => m.matchUpId === matchUpId)
      ?.sides,
  );

/** the stored matchUps of a copy of the record, lines included */
const recordMatchUps = (record: any) =>
  (record.events ?? [])
    .flatMap((event: any) => event.drawDefinitions ?? [])
    .flatMap((drawDefinition: any) => drawDefinition.structures ?? [])
    .flatMap((structure: any) => structure.matchUps ?? [])
    .flatMap((matchUp: any) => [matchUp, ...(matchUp.tieMatchUps ?? [])]);

/** a record as 7.x wrote it: the dual's sides keep the lineUps of the teams taken back out */
function plantSides({ matchUpId, sides }: { matchUpId: string; sides: any }) {
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  recordMatchUps(record).find((matchUp: any) => matchUp.matchUpId === matchUpId).sides = sides;
  tournamentEngine.setState(record);
}

/** a record as 7.x wrote it: a line keeps the result it held when its dual was cleared */
function plantLine(stored: any) {
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  Object.assign(
    recordMatchUps(record).find((matchUp: any) => matchUp.matchUpId === stored.matchUpId),
    stored,
  );
  tournamentEngine.setState(record);
}

const set = (matchUpId: string, outcome: any) => {
  let result: any = playFixtureResult({ drawId: 'd', matchUpId, outcome });
  expect(result.error).toBeUndefined();
};

/** the final holds only the produced DEFAULTED of a double default: the other semifinal decided, then cleared */
function finalOfADoubleDefaultAndAClearedSemifinal() {
  teamDraw(4, 'DOMINANT_DUO');
  set(dual(1, 1).matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  set(dual(1, 2).matchUpId, won(2));
  const final = dual(2, 1);
  const singles = final.tieMatchUps.find((line) => line.matchUpType === SINGLES);
  // the team present on side 2 with its lineUp, as a line written there stored it (`ensureSideLineUps`)
  const team = final.sides.find((side) => side.sideNumber === 2)?.participantId as string;
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: 'd' });
  const lineUp = getTeamLineUp({ drawDefinition, participantId: team }).lineUp;
  expect(lineUp?.length).toBeGreaterThan(0);
  const kept = { matchUpId: final.matchUpId, sides: [{ sideNumber: 1 }, { sideNumber: 2, lineUp }] };
  set(dual(1, 2).matchUpId, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  expect(dual(2, 1).drawPositions?.filter(Boolean) ?? []).toEqual([]);
  // the singles line won by side 1, the produced exit's side, as 7.x accepted it and left it once the semifinal was
  // cleared: a line is no longer won by a side holding no team (`aLineWonByAnEmptySideIsRefused`), and a departing team
  // takes its dual's line results (`aDepartingTeamTakesItsDualsLineResults`), so the record is planted
  plantLine({ matchUpId: singles.matchUpId, matchUpStatus: DEFAULTED, winningSide: 1 });
  const doubles = final.tieMatchUps.find((line) => line.matchUpType === DOUBLES);
  return { matchUpId: doubles.matchUpId, outcome: { matchUpStatus: DEFAULTED, winningSide: 1 }, kept };
}

/** a line of a semifinal won while both teams stood, both then taken back out (a cleared feeder, a double default) */
function correctedLineOfAnEmptiedSemifinal() {
  teamDraw(8, 'USTA_COLLEGE');
  set(dual(1, 4).matchUpId, won(1));
  set(dual(1, 3).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
  const singles = dual(2, 2).tieMatchUps.filter((line) => line.matchUpType === SINGLES)[0];
  set(singles.matchUpId, won(1));
  const kept = { matchUpId: dual(2, 2).matchUpId, sides: storedSides(dual(2, 2).matchUpId) };
  const wonLine = structuredClone(
    tournamentEngine
      .allDrawMatchUps({ drawId: 'd', inContext: false })
      .matchUps.find((m) => m.matchUpId === singles.matchUpId),
  );
  // the dual's own clear clears its lines; 7.x left the line's result, as the record below keeps it
  set(dual(2, 2).matchUpId, { matchUpStatus: TO_BE_PLAYED });
  set(dual(1, 4).matchUpId, { matchUpStatus: TO_BE_PLAYED });
  set(dual(1, 3).matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(dual(2, 2).drawPositions?.filter(Boolean) ?? []).toEqual([]);
  plantLine({
    matchUpId: wonLine.matchUpId,
    matchUpStatus: wonLine.matchUpStatus,
    winningSide: wonLine.winningSide,
    score: wonLine.score,
  });
  return { matchUpId: singles.matchUpId, outcome: { matchUpStatus: WALKOVER, winningSide: 2 }, kept };
}

const scenarios = {
  'a line deciding a dual that holds only a produced exit': finalOfADoubleDefaultAndAClearedSemifinal,
  'a line corrected under a dual both of whose teams were taken back out': correctedLineOfAnEmptiedSemifinal,
};

describe('a line given a winner under a dual holding no drawPositions is refused before the first write', () => {
  for (const [name, setup] of Object.entries(scenarios)) {
    it(`${name}`, () => {
      const { matchUpId, outcome } = setup();
      const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      const line = tournamentEngine
        .allDrawMatchUps({ drawId: 'd', inContext: true })
        .matchUps.find((m) => m.matchUpId === matchUpId);
      expect(line?.sides?.filter((side) => side.participantId)).toEqual([]);

      let result: any = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome });
      expect(result.error?.code).toEqual(INVALID_MATCHUP_STATUS.code);
      expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
    });

    it(`${name}, in a record whose dual kept the departed teams' lineUps`, () => {
      const { matchUpId, outcome, kept } = setup();
      plantSides(kept);
      const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);

      // a side holding no team shows no lineUp (`aSideWithNoTeamShowsNoLineUp`): the line names nobody, as without them
      const line = tournamentEngine
        .allDrawMatchUps({ drawId: 'd', inContext: true })
        .matchUps.find((m) => m.matchUpId === matchUpId);
      expect(line?.sides?.filter((side) => side.participantId)).toEqual([]);

      let result: any = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome });
      expect(result.error?.code).toEqual(INVALID_MATCHUP_STATUS.code);
      expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
    });
  }
});
