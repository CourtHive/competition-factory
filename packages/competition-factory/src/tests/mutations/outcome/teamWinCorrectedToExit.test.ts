import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, CURTIS_CONSOLATION, FEED_IN_CHAMPIONSHIP, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { SideExitProvenance } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'team-win-corrected';
const teamDuals = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((matchUp) => matchUp.tieMatchUps);

afterEach(() => vi.restoreAllMocks());

const drawn = () =>
  teamDuals().map((matchUp) => ({
    carried: Object.values((matchUp.sideExitProvenance ?? {}) as SideExitProvenance).map(
      (entry) => entry.matchUpStatus,
    ),
    participants: matchUp.sides?.map((side) => side.participantId ?? (side.bye && 'BYE')),
    place: [matchUp.structureName, matchUp.roundNumber, matchUp.roundPosition],
    positions: matchUp.drawPositions?.filter(Boolean),
    winningSide: matchUp.winningSide,
    status: matchUp.matchUpStatus,
  }));

/** The first match is played, the winner plays on, and the loser waits beside a BYE. */
function play(drawType: string, first: MatchUpOutcome) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [
      {
        tieFormat: {
          winCriteria: { valueGoal: 2 },
          collectionDefinitions: [
            {
              matchUpFormat: 'SET3-S:6/TB7',
              collectionName: 'Singles',
              collectionId: 'singles',
              matchUpType: SINGLES,
              matchUpCount: 3,
              matchUpValue: 1,
            },
          ],
        },
        participantsCount: 7,
        eventType: TEAM,
        drawSize: 8,
        drawType,
        drawId,
      },
    ],
    nonRandom: 77,
    setState: true,
  });
  expect(generated.success).toBe(true);
  attachTeamLineUps(drawId);
  const bye = defined(teamDuals().find((matchUp) => matchUp.matchUpStatus === 'BYE' && matchUp.roundNumber === 1));
  const main = teamDuals().filter((matchUp) => matchUp.structureId === bye.structureId);
  const source = defined(
    main.find(
      (matchUp) =>
        matchUp.winnerMatchUpId === bye.winnerMatchUpId &&
        matchUp.matchUpId !== bye.matchUpId &&
        matchUp.roundNumber === 1,
    ),
  );
  enter(source.matchUpId, first);
  enter(defined(source.winnerMatchUpId), { matchUpStatus: COMPLETED, winningSide: 1 });
  return source.matchUpId;
}

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const flags = { propagateRetirementAsExit: true, propagateExitStatus: true };
  const result = playFixtureResult({ ...flags, matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

it.each(
  [FEED_IN_CHAMPIONSHIP, COMPASS, OLYMPIC, CURTIS_CONSOLATION].flatMap((drawType) =>
    ([WALKOVER, DEFAULTED, RETIRED] as const).map((status) => [drawType, status] as const),
  ),
)('%s: a team win corrected to %s after the winner played on matches one entered that way', (drawType, status) => {
  const exit: MatchUpOutcome = { matchUpStatus: status, winningSide: 1 };
  play(drawType, exit);
  const expected = drawn();

  const source = play(drawType, { matchUpStatus: COMPLETED, winningSide: 1 });
  expect(drawn()).not.toEqual(expected);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(source, exit);
  expect(recorder).not.toHaveBeenCalled();
  expect(drawn()).toEqual(expected);
  expect(engine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
});
