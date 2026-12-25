import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getTournamentRecords } from '@Global/state/globalState';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

const drawId = 'followed';
const tieFormat = {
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
};

type Step = [round: number, position: number, outcome: MatchUpOutcome, structureIndex?: number];
type Options = { byes: boolean; carries: boolean };
const won = (winningSide: 1 | 2): MatchUpOutcome => ({ winningSide });
const exit = (matchUpStatus: typeof WALKOVER | typeof DEFAULTED, winningSide: 1 | 2): MatchUpOutcome => ({
  matchUpStatus,
  winningSide,
});
const doubleWalkover: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
const doubleDefault: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT };

/** Every matchUp of the draw: its result, and which drawPosition or BYE holds each side. */
function play(drawType: string, steps: Step[], { byes, carries }: Options, team: boolean) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, ...(team && { eventType: TEAM, tieFormat }) }],
    nonRandom: 400103,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const structures = record.events?.[0].drawDefinitions?.[0].structures;
  for (const [roundNumber, roundPosition, outcome, structureIndex = 0] of steps) {
    const { matchUpId } = defined(
      matchUpsOf(defined(structures?.[structureIndex]))?.find(
        (m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition,
      ),
    );
    const result = engine.setMatchUpStatus({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: byes } },
      propagateExitStatus: carries,
      matchUpId,
      outcome,
      drawId,
    });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  }
  return (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [])
    .filter((m) => !m.collectionId)
    .map(({ structureName, roundNumber, roundPosition, matchUpStatus, winningSide, sides }) => ({
      sides: sides?.map((side) => (side.participantId ? side.drawPosition : !!side.bye)),
      at: [structureName, roundNumber, roundPosition],
      matchUpStatus,
      winningSide,
    }));
}

describe('teams advance as players do', () => {
  it.each<[string, string, Step[], Options]>([
    [
      'a winner replaces one of two double defaults before the play-off',
      CURTIS_CONSOLATION,
      [
        [1, 4, doubleDefault],
        [1, 3, doubleDefault],
        [1, 4, exit(WALKOVER, 1)],
      ],
      { byes: false, carries: true },
    ],
    [
      'a double default in the semi-final leaves one finalist',
      DOUBLE_ELIMINATION,
      [
        [1, 1, won(1)],
        [1, 2, won(2)],
        [1, 3, won(1)],
        [1, 4, won(2)],
        [2, 1, won(1)],
        [2, 2, won(2)],
        [3, 1, doubleDefault],
      ],
      { byes: true, carries: true },
    ],
    [
      'a corrected Backdraw result leaves no finalist',
      DOUBLE_ELIMINATION,
      [
        [1, 2, won(2)],
        [1, 1, exit(WALKOVER, 1)],
        [1, 4, won(2)],
        [1, 3, doubleWalkover],
        [2, 1, exit(WALKOVER, 1)],
        [3, 1, exit(WALKOVER, 1), 1],
        [3, 1, doubleWalkover],
        [3, 1, doubleDefault, 1],
      ],
      { byes: true, carries: true },
    ],
    [
      "a default corrected to a win takes its exit back from the other player's",
      COMPASS,
      [
        [1, 1, exit(WALKOVER, 1)],
        [1, 2, exit(DEFAULTED, 1)],
        [2, 1, won(1)],
        [1, 2, won(1)],
      ],
      { byes: true, carries: true },
    ],
    [
      'a walkover corrected to a win beside an exit',
      FEED_IN_CHAMPIONSHIP,
      [
        [1, 1, exit(WALKOVER, 1)],
        [1, 2, exit(WALKOVER, 2)],
        [2, 1, doubleWalkover],
        [1, 1, won(1)],
      ],
      { byes: false, carries: true },
    ],
    [
      'a win corrected to a walkover carries into the other draw',
      FEED_IN_CHAMPIONSHIP,
      [
        [1, 1, won(1)],
        [1, 2, won(2)],
        [1, 1, exit(WALKOVER, 1)],
      ],
      { byes: true, carries: true },
    ],
    [
      'a walkover carried onto a match whose player arrived first',
      COMPASS,
      [
        [1, 2, won(1)],
        [1, 1, exit(DEFAULTED, 2)],
      ],
      { byes: false, carries: true },
    ],
    [
      'a walkover meets a double walkover',
      COMPASS,
      [
        [1, 3, doubleWalkover],
        [1, 4, exit(DEFAULTED, 2)],
      ],
      { byes: false, carries: true },
    ],
    [
      'a decided match becomes a double walkover',
      FIRST_MATCH_LOSER_CONSOLATION,
      [
        [1, 1, won(1)],
        [1, 2, won(2)],
        [1, 1, doubleWalkover],
      ],
      { byes: true, carries: false },
    ],
    [
      'both semi-finals are double exits',
      FEED_IN_CHAMPIONSHIP,
      [
        [1, 1, won(1)],
        [1, 2, won(2)],
        [1, 3, won(1)],
        [1, 4, won(2)],
        [2, 1, doubleWalkover],
        [2, 2, doubleDefault],
      ],
      { byes: true, carries: true },
    ],
  ])('%s in %s', (_label, drawType, steps, options) => {
    const singles = play(drawType, steps, options, false);
    expect(play(drawType, steps, options, true)).toStrictEqual(singles);
  });
});
