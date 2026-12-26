import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { COMPLETED, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'reenabled-auto-calc';
const duals = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((matchUp) => matchUp.tieMatchUps);

afterEach(() => vi.restoreAllMocks());

/** Lines are entered on the first dual, and then a result by hand on the dual itself. */
function enter(drawType: string, lines: (1 | 2)[], byHand?: MatchUpOutcome) {
  mocks.generateTournamentRecord({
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
        eventType: TEAM,
        drawSize: 8,
        drawType,
        drawId,
      },
    ],
    nonRandom: 9,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const { matchUpId, tieMatchUps } = duals()[0];
  const set = (id: string, outcome: MatchUpOutcome, disableAutoCalc?: boolean) => {
    const result = engine.setMatchUpStatus({ matchUpId: id, disableAutoCalc, outcome, drawId });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  };
  lines.forEach((winningSide, i) => set(defined(tieMatchUps)[i].matchUpId, { winningSide }));
  if (byHand) set(matchUpId, byHand, true);
  return matchUpId;
}

const drawn = () =>
  duals().map((matchUp) => ({
    participants: matchUp.sides?.map((side) => side.participantId),
    lines: matchUp.tieMatchUps?.map((line) => line.winningSide),
    byHand: matchUp.disableAutoCalc ?? matchUp._disableAutoCalc,
    positions: matchUp.drawPositions?.filter(Boolean),
    score: matchUp.score?.scoreStringSide1,
    winningSide: matchUp.winningSide,
    status: matchUp.matchUpStatus,
  }));

const score = {
  sets: [{ setNumber: 1, side1Score: 3, side2Score: 1, winningSide: 1 }],
  scoreStringSide1: '3-1',
  scoreStringSide2: '1-3',
};
const BY_HAND: [string, MatchUpOutcome][] = [
  ['a score', { matchUpStatus: COMPLETED, winningSide: 1, score }],
  ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['a retirement', { matchUpStatus: RETIRED, winningSide: 2 }],
  ['a winner', { winningSide: 2 }],
];
const LINES: [string, (1 | 2)[]][] = [
  ['no line played', []],
  ['one line won', [2]],
];

it.each(
  [SINGLE_ELIMINATION, COMPASS, FEED_IN_CHAMPIONSHIP].flatMap((drawType) =>
    LINES.flatMap(([played, lines]) => BY_HAND.map(([name, byHand]) => ({ drawType, played, name, lines, byHand }))),
  ),
)('$drawType: with $played, the lines take over from $name entered by hand', ({ drawType, lines, byHand }) => {
  enter(drawType, lines);
  const expected = drawn();

  const matchUpId = enter(drawType, lines, byHand);
  expect(drawn()).not.toEqual(expected);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  expect(engine.enableTieAutoCalc({ matchUpId, drawId }).success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(drawn()).toEqual(expected);
  expect(engine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
});

it('the same double walkover entered again can hand the scoring back to the lines', () => {
  const byHand: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
  const matchUpId = enter(SINGLE_ELIMINATION, [1], byHand);
  const before = drawn();
  expect(before[0].byHand).toBe(true);
  const result = engine.setMatchUpStatus({ enableAutoCalc: true, outcome: byHand, matchUpId, drawId });
  expect(result.success).toBe(true);
  expect(drawn()).toEqual(before.map((dual, index) => (index ? dual : { ...dual, byHand: undefined })));
});
