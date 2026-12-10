import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { TEAM } from '@Constants/eventConstants';
import {
  COMPLETED,
  DEAD_RUBBER,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  SUSPENDED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A LINE OF A DUAL SCORED BY HAND LEAVES THE DUAL'S WINNER WHERE IT WAS SENT. A dual decided by hand
 * (`disableAutoCalc`) is not retallied from its lines, so a line written under it does not change the dual's result,
 * and so nothing the dual directed is taken back. A line given a status that names no winner (a double exit,
 * IN_PROGRESS, SUSPENDED, DEAD_RUBBER), with or without `propagateExitStatus`, took the dual's winner back out of the
 * next dual while the dual stayed decided: `getDrawInconsistencies` then reported WINNER_NOT_ADVANCED, and
 * STALLED_POSITION where the next dual held a result. A line's double exit sends nobody on, and a line's result does
 * not change its dual's when the dual is scored by hand.
 */

type Route = 'direct' | 'executionQueue';
const drawId = 'handScoredDual';
const ROUTES: Route[] = ['direct', 'executionQueue'];

function generate() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(DOMINANT_DUO) }],
    setState: true,
    nonRandom: 1,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
}

const dual = (roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find(
      (matchUp: any) =>
        !matchUp.collectionId && matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition,
    );

function set(route: Route, matchUpId: string, outcome: any, flags: any = {}): any {
  const params = { drawId, matchUpId, outcome, ...flags };
  if (route === 'direct') return tournamentEngine.setMatchUpStatus(params);
  const queued: any = tournamentEngine.executionQueue([{ method: 'setMatchUpStatus', params }], false);
  return queued?.results?.[0] ?? queued;
}

const enter = (route: Route, matchUpId: string, outcome: any, flags: any = {}) =>
  expect(set(route, matchUpId, outcome, flags).success, JSON.stringify({ outcome, flags })).toEqual(true);

function inconsistencies(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const result: any = getDrawInconsistencies({ drawDefinition, drawId });
  return result?.valid === false ? result.inconsistencies.map((issue: any) => issue.issueType) : [];
}

const record = (matchUpId: string) => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return JSON.stringify(drawDefinition.structures[0].matchUps.find((m: any) => m.matchUpId === matchUpId));
};

describe('a line of a dual scored by hand, given a status that names no winner', () => {
  const statuses = [DOUBLE_DEFAULT, DOUBLE_WALKOVER, IN_PROGRESS, SUSPENDED, DEAD_RUBBER];
  const cases = ROUTES.flatMap((route) =>
    statuses.flatMap((matchUpStatus) =>
      [false, true].map((propagateExitStatus) => [route, matchUpStatus, propagateExitStatus] as const),
    ),
  );

  it.each(cases)(
    '%s, %s, propagateExitStatus %s: the dual keeps its winner, in the next dual',
    (route, status, carry) => {
      generate();
      const second = dual(1, 2);
      enter(route, second.matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
      const final = dual(2, 1);
      expect(final.drawPositions.filter(Boolean)).toEqual([second.drawPositions[0]]);
      const finalBefore = record(final.matchUpId);
      const firstBefore = record(dual(1, 1).matchUpId);

      enter(
        route,
        second.tieMatchUps[2].matchUpId,
        { matchUpStatus: status },
        carry ? { propagateExitStatus: true } : {},
      );

      const line = dual(1, 2).tieMatchUps[2];
      expect(line.matchUpStatus).toEqual(status);
      expect(line.winningSide).toBeUndefined();
      expect(dual(1, 2)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
      // the next dual and the other first-round dual: every value and stamp as they were
      expect(record(final.matchUpId)).toEqual(finalBefore);
      expect(record(dual(1, 1).matchUpId)).toEqual(firstBefore);
      expect(dual(2, 1).drawPositions.filter(Boolean)).toEqual([second.drawPositions[0]]);
      expect(inconsistencies()).toEqual([]);
    },
  );
});

describe('a line double default under a dual scored by hand whose winner has taken a walkover', () => {
  it.each(ROUTES)('%s: the walkover and its winner stand, and the draw is consistent', (route) => {
    generate();
    // the second dual a double default, carried; the first a double walkover: the final is their double exit
    enter(route, dual(1, 2).matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, { propagateExitStatus: true });
    enter(route, dual(1, 1).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, { allowChangePropagation: true });
    // the second dual given a winner by hand: its winner arrives in the final and takes the walkover
    enter(route, dual(1, 2).matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    const winner = dual(1, 2).drawPositions[0];
    expect(dual(2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(dual(2, 1).drawPositions.filter(Boolean)).toEqual([winner]);
    expect(inconsistencies()).toEqual([]);

    enter(route, dual(1, 2).tieMatchUps[2].matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, { propagateExitStatus: true });

    expect(dual(1, 2)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(dual(2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(dual(2, 1).drawPositions.filter(Boolean)).toEqual([winner]);
    expect(inconsistencies()).toEqual([]);
  });
});
