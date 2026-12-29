import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import { decideTeamByLines } from '@Tests/testHarness/teamByLines';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { SideExitProvenance } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'reset-passes-a-carried-exit';

/** how many exits a match records as having arrived from another match */
function carriedExits(matchUp: { sideExitProvenance?: SideExitProvenance }) {
  return Object.values(matchUp.sideExitProvenance ?? {}).filter((receipt) => receipt.matchUpStatus).length;
}
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};

afterEach(() => engine.reset());

const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const main = (roundNumber: number, roundPosition: number) =>
  defined(duals().find((m) => m.stage === MAIN && m.roundNumber === roundNumber && m.roundPosition === roundPosition));

function generate(drawType: string) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  attachTeamLineUps(drawId);
}

/** Where every team is and what every match holds. A team is named by the place it was drawn into. */
function standing() {
  const { drawDefinition } = engine.getEvent({ drawId });
  const structures = defined(drawDefinition?.structures);
  const drawn = new Map(
    defined(structures.find((structure) => structure.stage === MAIN && structure.stageSequence === 1))
      .positionAssignments?.filter((seat) => seat.participantId)
      .map((seat) => [seat.participantId, seat.drawPosition]),
  );
  const team = (participantId?: string) => participantId && drawn.get(participantId);
  return {
    seats: structures.map((structure) => ({
      structure: structure.structureName,
      seats: structure.positionAssignments?.map((seat) => ({
        drawPosition: seat.drawPosition,
        team: team(seat.participantId),
        bye: !!seat.bye,
      })),
    })),
    matches: duals()
      .map((m) => ({
        at: [m.structureName, m.roundNumber, m.roundPosition].join(' '),
        teams: m.sides?.map((side) => team(side.participantId)),
        status: m.matchUpStatus,
        winner: m.winningSide,
        scored: !!m.score?.scoreStringSide1,
        exits: carriedExits(m),
        lines: m.tieMatchUps?.map((line) => [line.matchUpStatus, line.winningSide]),
      }))
      .sort((a, b) => a.at.localeCompare(b.at)),
  };
}

/** what the first match sent on: every other match holding an exit, with the result it holds */
const exitsBeyond = (sourceId: string) =>
  duals().filter(
    (m) => m.matchUpId !== sourceId && [WALKOVER, DEFAULTED, DOUBLE_WALKOVER].includes(defined(m.matchUpStatus)),
  );

const exits: [string, MatchUpOutcome][] = [
  ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['a default', { matchUpStatus: DEFAULTED, winningSide: 1 }],
  ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
];
const removals = ['resetting the scorecard', 'clearing the result'] as const;

function remove(kind: (typeof removals)[number], matchUpId: string) {
  return kind === 'resetting the scorecard'
    ? engine.resetScorecard({ drawId, matchUpId })
    : engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } });
}

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS])('%s', (drawType) => {
  describe.each(exits)('%s carried out of the first match', (_name, outcome) => {
    function carry(neighbourFirst: boolean) {
      const [first, neighbour] = [main(1, 1), main(1, 2)];
      if (neighbourFirst) decideTeamByLines({ drawId, matchUpId: neighbour.matchUpId, winningSide: 1 });
      const entered = engine.setMatchUpStatus({
        drawId,
        matchUpId: first.matchUpId,
        outcome,
        propagateExitStatus: true,
      });
      expect(entered.success, JSON.stringify(entered.error)).toBe(true);
      if (!neighbourFirst) decideTeamByLines({ drawId, matchUpId: neighbour.matchUpId, winningSide: 1 });
      return first.matchUpId;
    }

    describe.each([true, false])('the neighbouring match played first: %s', (neighbourFirst) => {
      it.each(removals)('%s is not stopped by the exits it sent on, and takes them back', (removal) => {
        // a draw that holds only the neighbouring result
        generate(drawType);
        decideTeamByLines({ drawId, matchUpId: main(1, 2).matchUpId, winningSide: 1 });
        const expected = standing();
        expect(exitsBeyond(main(1, 1).matchUpId)).toEqual([]);

        generate(drawType);
        const matchUpId = carry(neighbourFirst);
        // nobody entered a result on any match beyond: each holds only the exit that arrived
        const beyond = exitsBeyond(matchUpId);
        expect(beyond.length).toBeGreaterThan(0);

        const result = remove(removal, matchUpId);

        expect(result.error).toBeUndefined();
        expect(result.success).toBe(true);
        expect(standing()).toStrictEqual(expected);
      });
    });

    it('a reset and a clear leave the same draw', () => {
      const after = removals.map((removal) => {
        generate(drawType);
        const matchUpId = carry(true);
        expect(remove(removal, matchUpId).success).toBe(true);
        return standing();
      });
      expect(after[0]).toStrictEqual(after[1]);
    });
  });
});
