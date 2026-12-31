import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  CANCELLED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'reasons';
const generate = (drawType: string) =>
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId } as any],
    nonRandom: 1,
    setState: true,
  });
const drawMatchUps = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const main = (roundPosition: number) =>
  defined(
    drawMatchUps().find(
      (m) =>
        m.roundNumber === 1 && m.roundPosition === roundPosition && ['Main', 'East'].includes(m.structureName ?? ''),
    ),
  );
const enter = (roundPosition: number, outcome: MatchUpOutcome, propagateExitStatus?: boolean) => {
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  const { matchUpId } = main(roundPosition);
  expect(engine.setMatchUpStatus({ propagateExitStatus, matchUpId, outcome, drawId }).success).toBe(true);
  expect(recorded).not.toHaveBeenCalled();
};
/** every match, without its reasons */
const picture = () =>
  drawMatchUps()
    .map((m) => [
      `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
      m.matchUpStatus,
      m.winningSide,
      m.score?.scoreStringSide1,
      m.sides?.map((side) => [side.participantId, !!side.bye]),
      m.sideExitProvenance,
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
const without = (outcome: MatchUpOutcome): MatchUpOutcome => ({ ...outcome, sideStatusCodes: undefined });

const walkover: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } };
const defaulted: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } };
const doubleWalkover: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } };
const doubleDefault: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } };

afterEach(() => vi.restoreAllMocks());

const HISTORIES: [string, [number, MatchUpOutcome, boolean?][]][] = [
  [
    'two exits meet',
    [
      [3, walkover, true],
      [4, defaulted, true],
    ],
  ],
  [
    'an exit is repeated',
    [
      [3, walkover, true],
      [3, walkover, true],
    ],
  ],
  [
    'a carried exit is withdrawn by a literal false',
    [
      [3, walkover, true],
      [3, walkover, false],
    ],
  ],
  [
    'a carried exit is given another status',
    [
      [3, walkover, true],
      [3, defaulted, true],
    ],
  ],
  [
    'a double exit is repeated',
    [
      [3, doubleWalkover],
      [3, doubleWalkover],
    ],
  ],
  [
    'a double exit becomes another',
    [
      [3, doubleWalkover],
      [3, doubleDefault],
    ],
  ],
];
const DRAWS = [
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  COMPASS,
];

describe.each(DRAWS)('%s: a reason changes nothing but itself', (drawType) => {
  it.each(HISTORIES)('%s', (_label, history) => {
    generate(drawType);
    for (const [at, outcome, carry] of history) enter(at, without(outcome), carry);
    const bare = picture();

    generate(drawType);
    for (const [at, outcome, carry] of history) enter(at, outcome, carry);
    expect(picture()).toEqual(bare);

    const [at, last] = history[history.length - 1];
    expect(main(at).sideStatusCodes).toEqual(last.sideStatusCodes);
  });
});

// a draw whose first two losers meet
describe.each(DRAWS.filter((drawType) => drawType !== CURTIS_CONSOLATION))(
  '%s: a reason goes with the exit it describes',
  (drawType) => {
    const receiver = () => defined(drawMatchUps().find((m) => m.matchUpId === main(3).loserMatchUpId));

    it('to the side of the player who carries it, in either order', () => {
      const codes = [
        [3, 4],
        [4, 3],
      ].map((order) => {
        generate(drawType);
        for (const at of order) enter(at, at === 3 ? walkover : defaulted, true);
        return receiver().sideStatusCodes;
      });
      expect(codes[0]).toEqual({ 1: 'W1', 2: 'DM' });
      expect(codes[1]).toEqual(codes[0]);
    });

    it('and leaves with it, while the other stays', () => {
      generate(drawType);
      enter(3, walkover, true);
      enter(4, defaulted, true);
      enter(3, walkover, false);
      // the player opposite wins by the default: only the exiting side has a reason
      expect(receiver().sideStatusCodes).toEqual({ 2: 'DM' });
      expect(receiver().winningSide).toBe(1);
    });
  },
);

it('goes on with a player who loses a second match by the same exit', () => {
  generate(COMPASS);
  enter(4, { matchUpStatus: undefined, winningSide: 1 } as MatchUpOutcome);
  enter(3, walkover, true);
  const loser = main(3).sides?.[1].participantId;
  const carried = drawMatchUps().filter((m) => m.sideStatusCodes && m.structureName !== 'East');
  expect(carried.map((m) => m.structureName).sort()).toEqual(['South', 'West']);
  for (const { sideStatusCodes, sides } of carried) {
    const side = sides?.find((s) => s.participantId === loser)?.sideNumber;
    expect(sideStatusCodes).toEqual({ [side as number]: 'W1' });
  }
});

describe('the points already played', () => {
  const played: MatchUpOutcome = mocks.generateOutcomeFromScoreString({
    matchUpFormat: FORMAT_STANDARD,
    scoreString: '6-2 6-2',
    winningSide: 1,
  }).outcome;
  const statuses = [INCOMPLETE, ABANDONED, CANCELLED] as const;
  it.each(statuses.flatMap((status) => [undefined, 'OA'].map((code) => ({ status, code }))))(
    'stay when the match is marked $status (reason: $code)',
    ({ status, code }) => {
      for (const first of [played, { ...played, matchUpStatus: RETIRED } as MatchUpOutcome]) {
        generate(SINGLE_ELIMINATION);
        enter(2, first);
        enter(2, { matchUpStatus: status, matchUpStatusCode: code });
        const { matchUpStatus, matchUpStatusCode, winningSide, score } = main(2);
        expect([matchUpStatus, matchUpStatusCode, winningSide]).toEqual([status, code, undefined]);
        expect(score?.scoreStringSide1).toBe('6-2 6-2');
      }
    },
  );

  it.each(statuses)('give the automatic team tally for %s', (status) => {
    const { outcome } = mocks.generateOutcomeFromScoreString({
      matchUpFormat: FORMAT_STANDARD,
      scoreString: '6-2 6-2',
      winningSide: 1,
    });
    const tieFormat = {
      collectionDefinitions: [
        {
          collectionId: 'singles',
          collectionName: 'Singles',
          matchUpType: 'SINGLES',
          matchUpCount: 3,
          matchUpValue: 1,
          matchUpFormat: FORMAT_STANDARD,
        },
      ],
      winCriteria: { valueGoal: 2 },
    };
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType: SINGLE_ELIMINATION, drawId, eventType: TEAM, tieFormat } as any],
      nonRandom: 1,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    const dual = () =>
      defined(drawMatchUps().find((m) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 2));
    for (const line of dual().tieMatchUps?.slice(0, 2) ?? [])
      expect(engine.setMatchUpStatus({ matchUpId: line.matchUpId, outcome, drawId }).success).toBe(true);
    expect(dual().winningSide).toBe(1);
    const { matchUpId } = dual();
    expect(engine.setMatchUpStatus({ outcome: { matchUpStatus: status }, matchUpId, drawId }).success).toBe(true);
    expect([dual().matchUpStatus, dual().winningSide, dual().score?.scoreStringSide1]).toEqual([
      status,
      undefined,
      status === CANCELLED ? undefined : '2-0',
    ]);
  });
});
