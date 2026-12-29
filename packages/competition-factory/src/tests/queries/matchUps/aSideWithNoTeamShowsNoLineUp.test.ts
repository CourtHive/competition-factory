import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTeamLineUp } from '@Query/drawDefinition/getTeamLineUp';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { TEAM } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A DUAL SIDE WITH NO TEAM SHOWS NO LINE-UP. A record written before a departing team took its lineUp with it can hold
 * that lineUp on a side of a dual its team has left. Hydration showed it on the empty side, and the dual's lines named
 * the departed team's players there. A side holding no team now hydrates without its stored lineUp, and its lines name
 * nobody on it; the record is not changed. A side holding a team shows its own stored lineUp as before, and one storing
 * none still resolves its lines from the draw's lineUps.
 */

const drawId = 'teamlessSide';

const final = (): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((matchUp: any) => !matchUp.collectionId && matchUp.roundNumber === 2);
const firstRound = (roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find(
      (matchUp: any) => !matchUp.collectionId && matchUp.roundNumber === 1 && matchUp.roundPosition === roundPosition,
    );
const recordMatchUps = (record: any): any[] =>
  record.events
    .flatMap((event: any) => event.drawDefinitions ?? [])
    .flatMap((drawDefinition: any) => drawDefinition.structures ?? [])
    .flatMap((structure: any) => structure.matchUps ?? []);
const lineSide = (line: any, sideNumber: number) => line.sides.find((side: any) => side.sideNumber === sideNumber);

/**
 * The final with side 1's team (the first semifinal won by its side 1) and side 2 empty, planted with a lineUp on each
 * side as a record can hold them: side 1 its own team's, side 2 a team that is not there (the second semifinal's).
 */
function finalWithALineUpOnItsEmptySide({ plantPresent }: { plantPresent: boolean }) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(DOMINANT_DUO) }],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
  const present = firstRound(1).sides.find((side: any) => side.sideNumber === 1).participantId;
  const departed = firstRound(2).sides.find((side: any) => side.sideNumber === 1).participantId;
  expect(
    playFixtureResult({ drawId, matchUpId: firstRound(1).matchUpId, outcome: { winningSide: 1 } }).success,
  ).toEqual(true);
  // CONTROL: side 1 holds the team, side 2 none
  expect(final().sides.map((side: any) => side.participantId)).toEqual([present, undefined]);

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const lineUpOf = (participantId: string) => getTeamLineUp({ drawDefinition, participantId }).lineUp;
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const stored = recordMatchUps(record).find((matchUp: any) => matchUp.matchUpId === final().matchUpId);
  stored.sides = [
    { sideNumber: 1, ...(plantPresent ? { lineUp: lineUpOf(present) } : {}) },
    { sideNumber: 2, lineUp: lineUpOf(departed) },
  ];
  tournamentEngine.setState(record);
  return { present, departed, planted: structuredClone(record) };
}

describe('a dual side holding no team', () => {
  it('hydrates without the lineUp it stores, its lines naming nobody there, the record unchanged', () => {
    const { planted } = finalWithALineUpOnItsEmptySide({ plantPresent: true });
    const dual = final();
    const empty = dual.sides.find((side: any) => side.sideNumber === 2);
    expect(empty.participantId).toBeUndefined();
    expect(empty.lineUp).toBeUndefined();
    for (const line of dual.tieMatchUps) expect(lineSide(line, 2)?.participantId).toBeUndefined();
    // read only: the stored side keeps what it holds
    expect(tournamentEngine.getTournament().tournamentRecord).toEqual(planted);
  });

  it('leaves a side holding its team showing its own stored lineUp', () => {
    const { present } = finalWithALineUpOnItsEmptySide({ plantPresent: true });
    const side = final().sides.find((candidate: any) => candidate.sideNumber === 1);
    expect(side.participantId).toEqual(present);
    expect(side.lineUp?.length).toBeGreaterThan(0);
    for (const line of final().tieMatchUps) expect(lineSide(line, 1)?.participantId).toBeDefined();
  });

  it("leaves a side holding its team and storing no lineUp resolved from the draw's lineUps", () => {
    finalWithALineUpOnItsEmptySide({ plantPresent: false });
    const side = final().sides.find((candidate: any) => candidate.sideNumber === 1);
    expect(side.lineUp).toBeUndefined();
    for (const line of final().tieMatchUps) expect(lineSide(line, 1)?.participantId).toBeDefined();
  });
});
