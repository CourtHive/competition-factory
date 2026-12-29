import { decideTeamByLines } from '@Tests/testHarness/teamByLines';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { CURTIS_CONSOLATION, DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/matchUpTypes';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A TEAM DUAL'S EXIT RECORDED BEFORE THE OPPONENT ARRIVED SENDS THE EXITING TEAM OVER THE LOSER LINK.
 *
 * A DEFAULTED recorded against an empty side waits for the opponent, with no winner. When the opponent arrives the
 * exit is decided, and the team that exited is that matchUp's loser: it goes on over the loser link, as a singles
 * participant does and as the same default recorded with both teams present sends it. The dual's loser was never
 * asked of the forward settle, so the BYE placed at the loser seat while the exit waited was left standing in the
 * team's place, and that BYE wiped whatever the loser target's dual already held. A placement that advances the
 * opponent into the exit through a BYE left the loser seat empty in the same way.
 */

const drawId = 'teamWaitingExit';

const all = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const matchUpAt = (structureName: string, roundNumber: number, roundPosition: number): any =>
  all().find(
    (matchUp: any) =>
      !matchUp.collectionId &&
      matchUp.structureName === structureName &&
      matchUp.roundNumber === roundNumber &&
      matchUp.roundPosition === roundPosition,
  );
const decide = (matchUpId: string, outcome: any) => tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
const seatOf = (matchUp: any, sideNumber: number) => matchUp.sides.find((side: any) => side.sideNumber === sideNumber);
const sideOf = (matchUp: any, participantId: string) =>
  matchUp.sides.find((side: any) => side.participantId === participantId);

function generate(drawType: string, eventType: string, participantsCount = 8) {
  const tieFormat = eventType === TEAM ? resolveTieFormat(DOMINANT_DUO) : undefined;
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 8, participantsCount, drawType, eventType, tieFormat }],
    setState: true,
  });
  if (eventType === TEAM) generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
}

// the participant on side 1 of Main R2P1: the winner of Main R1P1
const exiter = () => seatOf(matchUpAt('Main', 2, 1), 1).participantId;

const scenarios: [string, string, number, number][] = [
  [CURTIS_CONSOLATION, 'Play Off', 1, 1],
  [DOUBLE_ELIMINATION, 'Backdraw', 2, 1],
];

describe('a dual exit recorded before the opponent arrived', () => {
  it.each(scenarios)('%s: the defaulted team takes its loser seat when the opponent arrives', (drawType, ...target) => {
    generate(drawType, TEAM);
    decideTeamByLines({ drawId, matchUpId: matchUpAt('Main', 1, 1).matchUpId, winningSide: 1 });
    const defaulted = exiter();
    // side 2 is still empty: the exit waits
    const waiting = decide(matchUpAt('Main', 2, 1).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
    expect(waiting.success).toEqual(true);
    expect(matchUpAt('Main', 2, 1).winningSide).toBeUndefined();

    // the opponent arrives and takes the default
    decideTeamByLines({ drawId, matchUpId: matchUpAt('Main', 1, 2).matchUpId, winningSide: 1 });
    expect(matchUpAt('Main', 2, 1).winningSide).toEqual(2);

    const loserSeat = matchUpAt(...target);
    expect(loserSeat.sides.some((side: any) => side.bye)).toEqual(false);
    const side = sideOf(loserSeat, defaulted);
    expect(side).toBeDefined();
    expect(side.lineUp?.length).toBeGreaterThan(0);
  });

  it.each(scenarios)('%s: the same default recorded with both teams present', (drawType, ...target) => {
    generate(drawType, TEAM);
    decideTeamByLines({ drawId, matchUpId: matchUpAt('Main', 1, 1).matchUpId, winningSide: 1 });
    decideTeamByLines({ drawId, matchUpId: matchUpAt('Main', 1, 2).matchUpId, winningSide: 1 });
    const defaulted = exiter();
    const result = decide(matchUpAt('Main', 2, 1).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
    expect(result.success).toEqual(true);
    expect(matchUpAt('Main', 2, 1).winningSide).toEqual(2);

    const loserSeat = matchUpAt(...target);
    expect(loserSeat.sides.some((side: any) => side.bye)).toEqual(false);
    expect(sideOf(loserSeat, defaulted)?.lineUp?.length).toBeGreaterThan(0);
  });

  it.each(scenarios)('%s: singles places the defaulted participant the same way', (drawType, ...target) => {
    generate(drawType, SINGLES);
    expect(decide(matchUpAt('Main', 1, 1).matchUpId, { winningSide: 1 }).success).toEqual(true);
    const defaulted = exiter();
    expect(decide(matchUpAt('Main', 2, 1).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 }).success).toEqual(
      true,
    );
    expect(matchUpAt('Main', 2, 1).winningSide).toBeUndefined();
    expect(decide(matchUpAt('Main', 1, 2).matchUpId, { winningSide: 1 }).success).toEqual(true);
    expect(matchUpAt('Main', 2, 1).winningSide).toEqual(2);

    const loserSeat = matchUpAt(...target);
    expect(loserSeat.sides.some((side: any) => side.bye)).toEqual(false);
    expect(sideOf(loserSeat, defaulted)).toBeDefined();
  });

  it('the Play Off dual keeps the line result it already held', () => {
    generate(CURTIS_CONSOLATION, TEAM);
    for (const roundPosition of [1, 3, 4]) {
      decideTeamByLines({ drawId, matchUpId: matchUpAt('Main', 1, roundPosition).matchUpId, winningSide: 1 });
    }
    // the loser of Main R2P2 waits in the Play Off for the loser of Main R2P1
    decideTeamByLines({ drawId, matchUpId: matchUpAt('Main', 2, 2).matchUpId, winningSide: 1 });
    const line = matchUpAt('Play Off', 1, 1).tieMatchUps[0];
    expect(decide(line.matchUpId, { matchUpStatus: DOUBLE_WALKOVER }).success).toEqual(true);

    const defaulted = exiter();
    expect(decide(matchUpAt('Main', 2, 1).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 }).success).toEqual(
      true,
    );
    decideTeamByLines({ drawId, matchUpId: matchUpAt('Main', 1, 2).matchUpId, winningSide: 1 });

    const playOff = matchUpAt('Play Off', 1, 1);
    expect(playOff.sides.some((side: any) => side.bye)).toEqual(false);
    expect(sideOf(playOff, defaulted)).toBeDefined();
    const kept = playOff.tieMatchUps.find((tieMatchUp: any) => tieMatchUp.matchUpId === line.matchUpId);
    expect(kept.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  });

  it.each([TEAM, SINGLES])('%s: a placement that awards the exit sends the defaulted side on', (eventType) => {
    // seven entries: Main R1P1 is a BYE, so its participant waits in Main R2P1 for the winner of Main R1P2
    generate(CURTIS_CONSOLATION, eventType, 7);
    const defaulted = exiter();
    expect(defaulted).toBeDefined();
    const waiting = decide(matchUpAt('Main', 2, 1).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
    expect(waiting.success).toEqual(true);
    expect(matchUpAt('Main', 2, 1).winningSide).toBeUndefined();

    // a BYE replaces one side of Main R1P2: the other advances into Main R2P1 and is awarded the default
    const { structureId, drawPositions } = matchUpAt('Main', 1, 2);
    const drawPosition = drawPositions[1];
    const removed: any = tournamentEngine.removeDrawPositionAssignment({
      replaceWithBye: true,
      drawPosition,
      structureId,
      drawId,
    });
    expect(removed.success).toEqual(true);
    expect(matchUpAt('Main', 2, 1).winningSide).toEqual(2);

    const side = sideOf(matchUpAt('Play Off', 1, 1), defaulted);
    expect(side).toBeDefined();
    if (eventType === TEAM) expect(side.lineUp?.length).toBeGreaterThan(0);
  });
});
