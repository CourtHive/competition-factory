import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { getTournamentRecords } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants and types
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { Tournament } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/eventConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * A team carries its line-up into the next dual, onto the side it holds there. Two drawPositions sort ascending, so
 * past a round that feeds new positions in, the team from the lower feeder can be side 1, and a team already waiting
 * changes side when a lower position arrives. Its line-up goes with it: on the other side, its players' wins count for
 * the opponent, and the team that lost on court goes on.
 */
const drawId = 'line-up-sides';
const CLEARED = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: { sets: [] } };

let teamOf: Map<string, string>;

function generate(drawType: string, drawSize = 8, participantsCount = drawSize) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { tieFormat: resolveTieFormat('DOMINANT_DUO'), eventType: TEAM, participantsCount, drawType, drawSize, drawId },
    ],
    nonRandom: 400101,
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
  const { participants } = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM] } });
  teamOf = new Map(
    participants.flatMap(({ individualParticipantIds, participantId }: any) =>
      individualParticipantIds.map((id: string) => [id, participantId]),
    ),
  );
}

const duals = (): HydratedMatchUp[] =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter(({ matchUpType }: HydratedMatchUp) => matchUpType === TEAM);

const dualAt = (structureName: string, roundNumber: number, roundPosition: number) =>
  duals().find(
    (dual) =>
      dual.structureName === structureName && dual.roundNumber === roundNumber && dual.roundPosition === roundPosition,
  ) as HydratedMatchUp;

const setResult = (matchUpId: string, outcome: any) =>
  expect(tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId }).success).toEqual(true);

const winLines = (dual: HydratedMatchUp, winningSide: number) =>
  dual.tieMatchUps?.forEach(({ matchUpId }) => setResult(matchUpId, { winningSide }));

/** each team's line-up, where a side holds a team and a line-up, names that team's players */
function expectOwnLineUps(after: string) {
  let held = 0;
  for (const { structureName, roundNumber, roundPosition, sides } of duals()) {
    for (const { participantId, sideNumber, lineUp } of sides ?? []) {
      if (!participantId || !lineUp?.length) continue;
      held += 1;
      const teams = [...new Set(lineUp.map((assignment) => teamOf.get(assignment.participantId as string)))];
      const where = `${structureName}|${roundNumber}|${roundPosition} side ${sideNumber}, after ${after}`;
      expect(teams, where).toEqual([participantId]);
    }
  }
  expect(held).toBeGreaterThan(0);
}

it.each([
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
])('every line-up stays with its team as a %s is played out', (drawType) => {
  // the winners differ from one pass to the next, so that lower and higher positions arrive in either order; with
  // BYEs, first-round winners also reach the consolation
  for (const [drawSize, participantsCount] of [
    [16, 16],
    [8, 5],
  ]) {
    for (const pattern of [0b0110100, 0b1011010, 0b1100101]) {
      generate(drawType, drawSize, participantsCount);
      let played = 0;
      for (; played < 60; played += 1) {
        const ready = duals().filter(({ winningSide, sides }) => !winningSide && sides?.every((s) => s.participantId));
        if (!ready.length) break;
        const dual = ready[(played * pattern) % ready.length];
        winLines(dual, ((pattern >> (played % 7)) & 1) + 1);
        expectOwnLineUps(`${dual.structureName}|${dual.roundNumber}|${dual.roundPosition}`);
      }
      expect(played).toBeGreaterThanOrEqual(participantsCount - 1);
    }
  }
});

/** Consolation round 3 of a feed-in championship, reached first by the higher of its two positions, then by the lower */
function reachedByHigherThenLower() {
  generate(FEED_IN_CHAMPIONSHIP);
  for (const roundPosition of [1, 2, 3, 4]) winLines(dualAt('Main', 1, roundPosition), 1);
  for (const roundPosition of [1, 2]) winLines(dualAt('Main', 2, roundPosition), 1);
  for (const roundPosition of [1, 2]) winLines(dualAt('Consolation', 1, roundPosition), 1);
  winLines(dualAt('Consolation', 2, 1), 2);
  const [waiting] = dualAt('Consolation', 3, 1).drawPositions as number[];
  winLines(dualAt('Consolation', 2, 2), 1);
  const reached = dualAt('Consolation', 3, 1);
  // CONTROL: the waiting team has changed side
  expect(reached.drawPositions?.indexOf(waiting)).toEqual(1);
  return reached;
}

it('the team whose players win every line goes on', () => {
  const dual = reachedByHigherThenLower();
  expectOwnLineUps('both arrived');
  expect(dual.sides?.every(({ lineUp }) => lineUp?.length)).toEqual(true);
  const [{ participantId: winner }] = dual.sides as any[];
  for (const { matchUpId, sides } of dual.tieMatchUps ?? []) {
    const side = sides?.find(({ participant }: any) =>
      [participant?.participantId, ...(participant?.individualParticipantIds ?? [])].some(
        (id) => teamOf.get(id) === winner,
      ),
    );
    setResult(matchUpId, { winningSide: side?.sideNumber });
  }
  const decided = dualAt('Consolation', 3, 1);
  expect(decided.sides?.find(({ sideNumber }) => sideNumber === decided.winningSide)?.participantId).toEqual(winner);
});

it.each([
  ['the dual', (dual: HydratedMatchUp) => setResult(dual.matchUpId, CLEARED)],
  ['its lines', (dual: HydratedMatchUp) => dual.tieMatchUps?.forEach(({ matchUpId }) => setResult(matchUpId, CLEARED))],
])('a feeder cleared by %s and entered again leaves each line-up with its team', (_, clear) => {
  reachedByHigherThenLower();
  for (const [roundPosition, winningSide] of [
    [1, 2],
    [2, 1],
  ]) {
    clear(dualAt('Consolation', 2, roundPosition));
    expectOwnLineUps(`clearing ${roundPosition}`);
    expect(dualAt('Consolation', 3, 1).sides?.filter(({ lineUp }) => lineUp?.length)).toHaveLength(1);
    winLines(dualAt('Consolation', 2, roundPosition), winningSide);
    expectOwnLineUps(`entering ${roundPosition} again`);
    expect(dualAt('Consolation', 3, 1).sides?.filter(({ lineUp }) => lineUp?.length)).toHaveLength(2);
  }
});

it('a record saved with the two line-ups exchanged is put right by clearing both feeders and entering them again', () => {
  const { matchUpId } = reachedByHigherThenLower();
  const [tournamentRecord] = Object.values(getTournamentRecords()) as Tournament[];
  const stored: any = tournamentRecord.events
    ?.flatMap((event) => event.drawDefinitions ?? [])
    .flatMap((drawDefinition) => drawDefinition.structures ?? [])
    .flatMap((structure) => matchUpsOf(structure) ?? [])
    .find((matchUp) => matchUp.matchUpId === matchUpId);
  const [side1, side2] = stored.sides;
  [side1.lineUp, side2.lineUp] = [side2.lineUp, side1.lineUp];
  expect(() => expectOwnLineUps('the exchange')).toThrow();

  for (const roundPosition of [1, 2]) setResult(dualAt('Consolation', 2, roundPosition).matchUpId, CLEARED);
  winLines(dualAt('Consolation', 2, 1), 2);
  winLines(dualAt('Consolation', 2, 2), 1);
  expectOwnLineUps('both entered again');
  expect(dualAt('Consolation', 3, 1).sides?.every(({ lineUp }) => lineUp?.length)).toEqual(true);
});
