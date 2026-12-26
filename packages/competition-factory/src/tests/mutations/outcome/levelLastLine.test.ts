import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

/**
 * Every line of these duals is timed and can end level. The total over all of them decides the dual, so the last line
 * can complete it without having a winner itself.
 */
const drawId = 'level-last-line';
type Points = [number, number];

const duals = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((matchUp) => matchUp.tieMatchUps);

function timed([side1Score, side2Score]: Points): MatchUpOutcome {
  const leading = side1Score > side2Score ? 1 : 2;
  const winningSide = side1Score === side2Score ? undefined : leading;
  return {
    score: { sets: [{ setNumber: 1, side1Score, side2Score, winningSide }] },
    matchUpStatus: COMPLETED,
    winningSide,
  };
}

function play(drawType: string, lines: Points[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        tieFormat: {
          winCriteria: { aggregateValue: true },
          collectionDefinitions: [
            {
              matchUpFormat: 'SET1-S:T10',
              collectionName: 'Singles',
              collectionId: 'singles',
              matchUpType: SINGLES,
              matchUpCount: 3,
              scoreValue: 1,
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
  lines.forEach((points, index) => {
    const { matchUpId: lineId } = defined(tieMatchUps)[index];
    const result = engine.setMatchUpStatus({ outcome: timed(points), matchUpId: lineId, drawId });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  });
  return () => defined(duals().find((matchUp) => matchUp.matchUpId === matchUpId));
}

afterEach(() => vi.restoreAllMocks());

describe.each([SINGLE_ELIMINATION, COMPASS, ROUND_ROBIN])('%s', (drawType) => {
  it.each<[string, Points[], 1 | 2, string]>([
    [
      'side 1',
      [
        [12, 8],
        [10, 10],
        [10, 10],
      ],
      1,
      '32-28',
    ],
    [
      'side 2',
      [
        [8, 12],
        [11, 10],
        [10, 10],
      ],
      2,
      '29-32',
    ],
  ])('a level last line completes the dual for %s, who leads on the total', (_name, lines, winner, score) => {
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const dual = play(drawType, lines)();
    expect(recorder).not.toHaveBeenCalled();
    expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: winner });
    expect(dual.score?.scoreStringSide1).toBe(score);
    expect(dual.tieMatchUps?.[2]).toMatchObject({ matchUpStatus: COMPLETED });
    expect(dual.tieMatchUps?.[2].winningSide).toBeUndefined();

    const next = duals().find((matchUp) => matchUp.matchUpId === dual.winnerMatchUpId);
    const sent = next?.sides?.map((side) => side.participantId).filter(Boolean);
    const expected = defined(dual.sides).find((side) => side.sideNumber === winner)?.participantId;
    expect(sent).toEqual(drawType === ROUND_ROBIN ? undefined : [expected]);
  });

  it('the dual stays open while a line is left to play', () => {
    const dual = play(drawType, [
      [12, 8],
      [10, 10],
    ])();
    expect(dual.matchUpStatus).toBe(IN_PROGRESS);
    expect(dual.winningSide).toBeUndefined();
  });
});
