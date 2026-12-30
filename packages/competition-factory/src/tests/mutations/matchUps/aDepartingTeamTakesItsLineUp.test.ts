import { enterManualWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import {
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/matchUpTypes';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A TEAM THAT LEAVES A DRAW POSITION TAKES ITS LINEUP FROM EVERY DUAL STILL HOLDING THAT POSITION.
 *
 * A dual's loser goes over its loser link into a seat of another structure, and on past a BYE into the dual beyond.
 * Clearing or changing the result takes the team back out of that seat, and the BYE-advanced dual keeps the position
 * (a BYE advancement is positioning, not a result). The lineUp the team carried stayed on both duals' sides:
 *
 *  - clearing the dual, on the seat's dual and on the dual beyond the BYE;
 *  - by its lines, on the dual beyond the BYE.
 *
 * With no team in the seat, those duals' lines went on naming the team's players, and a line written afterwards was
 * resolved through them. The same held on the winner's side for a lineUp stored on the next dual (a lineUp edit there)
 * when the dual's own result was cleared.
 */

const drawId = 'departingLineUp';

const all = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const stored = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: false }).matchUps ?? [];
const dualAt = (structureName: string, roundNumber: number, roundPosition: number): any =>
  all().find(
    (matchUp) =>
      !matchUp.collectionId &&
      matchUp.structureName === structureName &&
      matchUp.roundNumber === roundNumber &&
      matchUp.roundPosition === roundPosition,
  );
const decide = (matchUpId: string, outcome: any): any => playFixtureResult({ drawId, matchUpId, outcome });
const cleared = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: undefined };
const won = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;

function generate(drawType: string, participantsCount = 8) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawId, drawSize: 8, participantsCount, drawType, eventType: TEAM, tieFormat: resolveTieFormat(DOMINANT_DUO) },
    ],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
}

/** every dual side that holds no team, yet stores a lineUp or names a player on one of its lines */
function teamlessSidesNamingPlayers(): string[] {
  const storedById = new Map(stored().map((matchUp) => [matchUp.matchUpId, matchUp]));
  const found: string[] = [];
  for (const dual of all().filter((matchUp) => matchUp.matchUpType === TEAM)) {
    for (const side of dual.sides ?? []) {
      if (side.participantId || !side.sideNumber) continue;
      const where = `${dual.structureName} R${dual.roundNumber}P${dual.roundPosition} side ${side.sideNumber}`;
      const storedSide = storedById.get(dual.matchUpId)?.sides?.find((s: any) => s.sideNumber === side.sideNumber);
      if (storedSide?.lineUp) found.push(`${where}: stored lineUp`);
      const named = (dual.tieMatchUps ?? []).some(
        (line: any) => line.sides?.find((s: any) => s.sideNumber === side.sideNumber)?.participantId,
      );
      if (named) found.push(`${where}: lines name players`);
    }
  }
  return found;
}

function invariantsClean() {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  expect(getInvariantViolations({ matchUps: all(), drawDefinition })).toEqual([]);
}

// the loser of Main R1P2 is fed opposite the BYE left by the seven-team draw and goes on past it
const pastTheBye: [string, string, number, number][] = [
  [FEED_IN_CHAMPIONSHIP, 'Consolation', 2, 1],
  [FIRST_MATCH_LOSER_CONSOLATION, 'Consolation', 2, 1],
  [DOUBLE_ELIMINATION, 'Backdraw', 2, 2],
];

describe('a loser seat taken back', () => {
  it.each([FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, DOUBLE_ELIMINATION])(
    '%s: clearing the dual’s own result takes the lineUp from the loser’s seat',
    (drawType) => {
      generate(drawType);
      const source = dualAt('Main', 1, 1);
      expect(decide(source.matchUpId, { winningSide: 1 }).success).toEqual(true);
      const loserId = source.sides.find((side: any) => side.sideNumber === 2).participantId;
      const seat = all().find((matchUp) => matchUp.matchUpId === dualAt('Main', 1, 1).loserMatchUpId);
      // CONTROL: the loser arrived with its lineUp
      expect(seat.sides.find((side: any) => side.participantId === loserId)?.lineUp?.length).toBeGreaterThan(0);

      expect(decide(source.matchUpId, cleared).success).toEqual(true);
      expect(teamlessSidesNamingPlayers()).toEqual([]);
      invariantsClean();
    },
  );

  it.each(pastTheBye)(
    '%s: clearing the dual’s own result takes it from the dual past the BYE too',
    (drawType, structureName, roundNumber, roundPosition) => {
      generate(drawType, 7);
      const source = dualAt('Main', 1, 2);
      expect(decide(source.matchUpId, { winningSide: 1 }).success).toEqual(true);
      const loserId = source.sides.find((side: any) => side.sideNumber === 2).participantId;
      // CONTROL: the loser went on past the BYE with its lineUp
      const beyond = dualAt(structureName, roundNumber, roundPosition);
      expect(beyond.sides.find((side: any) => side.participantId === loserId)?.lineUp?.length).toBeGreaterThan(0);

      expect(decide(source.matchUpId, cleared).success).toEqual(true);
      const emptied = dualAt(structureName, roundNumber, roundPosition);
      expect(emptied.sides.some((side: any) => side.participantId === loserId)).toEqual(false);
      expect(teamlessSidesNamingPlayers()).toEqual([]);
      invariantsClean();
    },
  );

  it.each(pastTheBye)(
    '%s: a dual its lines un-decide takes it from the dual past the BYE',
    (drawType, structureName, roundNumber, roundPosition) => {
      generate(drawType, 7);
      const source = dualAt('Main', 1, 2);
      // two of the three lines reach the value goal
      const lines = source.tieMatchUps.slice(0, 2);
      for (const line of lines) expect(decide(line.matchUpId, { winningSide: 1 }).success).toEqual(true);
      expect(dualAt('Main', 1, 2).winningSide).toEqual(1);
      const loserId = source.sides.find((side: any) => side.sideNumber === 2).participantId;
      const beyond = dualAt(structureName, roundNumber, roundPosition);
      expect(beyond.sides.find((side: any) => side.participantId === loserId)?.lineUp?.length).toBeGreaterThan(0);

      for (const line of lines) expect(decide(line.matchUpId, cleared).success).toEqual(true);
      expect(dualAt('Main', 1, 2).winningSide).toBeUndefined();
      expect(teamlessSidesNamingPlayers()).toEqual([]);
      invariantsClean();
    },
  );

  it.each(pastTheBye)(
    '%s: a changed winner seats the new loser with its own lineUp',
    (drawType, structureName, roundNumber, roundPosition) => {
      generate(drawType, 7);
      const source = dualAt('Main', 1, 2);
      expect(decide(source.matchUpId, { winningSide: 1 }).success).toEqual(true);
      const teamAt = (sideNumber: number) =>
        source.sides.find((side: any) => side.sideNumber === sideNumber).participantId;

      expect(decide(source.matchUpId, { winningSide: 2 }).success).toEqual(true);
      const beyond = dualAt(structureName, roundNumber, roundPosition);
      expect(beyond.sides.some((side: any) => side.participantId === teamAt(2))).toEqual(false);
      const newLoser = beyond.sides.find((side: any) => side.participantId === teamAt(1));
      expect(newLoser).toBeDefined();
      const { participant } = tournamentEngine.findParticipant({ participantId: teamAt(1) });
      const members = new Set(participant.individualParticipantIds);
      // every player the new loser's side names on a line is one of its own
      for (const line of beyond.tieMatchUps) {
        const named = line.sides.find((side: any) => side.sideNumber === newLoser.sideNumber);
        const ids = named?.participant?.individualParticipantIds ?? [named?.participantId].filter(Boolean);
        for (const id of ids) expect(members.has(id)).toEqual(true);
      }
      expect(teamlessSidesNamingPlayers()).toEqual([]);
      invariantsClean();
    },
  );

  it('a line written on the emptied side resolves nobody there', () => {
    generate(FEED_IN_CHAMPIONSHIP, 7);
    const source = dualAt('Main', 1, 2);
    expect(decide(source.matchUpId, { winningSide: 1 }).success).toEqual(true);
    expect(decide(source.matchUpId, cleared).success).toEqual(true);

    const emptied = dualAt('Consolation', 2, 1);
    const line = emptied.tieMatchUps.find((tieMatchUp: any) => tieMatchUp.matchUpType === SINGLES);
    // the line names a player only for a side that holds a team: before, the departed team's side named one of its own
    const teams = emptied.sides.filter((side: any) => side.participantId).map((side: any) => side.sideNumber);
    const named = line.sides.filter((side: any) => side.participantId).map((side: any) => side.sideNumber);
    expect(named).toEqual(teams);

    // a line whose sides do not both hold a participant takes no result
    const result = decide(line.matchUpId, won(1));
    expect(result.error?.code).toEqual(MISSING_ASSIGNMENTS.code);
    const after = all().find((matchUp) => matchUp.matchUpId === line.matchUpId);
    expect(after.winningSide).toBeUndefined();
    expect(after.sides.filter((side: any) => side.participantId).length).toBeLessThan(2);
    invariantsClean();
  });
});

describe('a winner taken back', () => {
  it('clearing the dual’s own result takes the lineUp it holds on the next dual', () => {
    generate(FEED_IN_CHAMPIONSHIP);
    const source = dualAt('Main', 1, 1);
    expect(decide(source.matchUpId, { winningSide: 1 }).success).toEqual(true);
    // a lineUp edit on the next dual stores the winner's lineUp on its side there
    const next = dualAt('Main', 2, 1);
    const line = next.tieMatchUps.find((tieMatchUp: any) => tieMatchUp.matchUpType === SINGLES);
    const participantId = line.sides.find((side: any) => side.sideNumber === 1).participantId;
    let result: any = tournamentEngine.removeTieMatchUpParticipantId({
      tieMatchUpId: line.matchUpId,
      participantId,
      drawId,
    });
    expect(result.success).toEqual(true);
    const storedNext = () => stored().find((matchUp) => matchUp.matchUpId === next.matchUpId);
    expect(storedNext().sides.find((side: any) => side.sideNumber === 1)?.lineUp?.length).toBeGreaterThan(0);

    result = decide(source.matchUpId, cleared);
    expect(result.success).toEqual(true);
    expect(Object.hasOwn(storedNext(), 'sides')).toBe(false);
    expect(teamlessSidesNamingPlayers()).toEqual([]);
    invariantsClean();
  });
});

describe('a winner advanced by the dual’s own call', () => {
  // outcome-pipeline.md: "Nothing is carried from the dual: its winner's next dual takes no line-up". Its lines are
  // resolved from the draw's lineUps, the team's most recent (hydration.md)
  it('stores no lineUp on the next dual, and the next dual’s lines still name the team’s players', () => {
    generate(DOUBLE_ELIMINATION);
    const source = dualAt('Main', 1, 2);
    expect(enterManualWinner({ drawId, matchUpId: source.matchUpId, outcome: { winningSide: 1 } }).success).toEqual(
      true,
    );
    const winnerId = source.sides.find((side: any) => side.sideNumber === 1).participantId;
    const next = dualAt('Main', 2, 1);
    const side = next.sides.find((candidate: any) => candidate.participantId === winnerId);
    expect(side.lineUp).toBeUndefined();
    for (const line of next.tieMatchUps) {
      expect(line.sides.find((s: any) => s.sideNumber === side.sideNumber)?.participantId).toBeDefined();
    }
  });
});
