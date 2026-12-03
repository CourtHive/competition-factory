import { PRODUCED_EXIT_POLICY } from '@Tests/testHarness/exitPropagation/producedExitPolicy';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A produced exit waits in West|2|1 until a participant arrives — SIGNAL 1, fixed 2026-09-21.
 *
 * Found by the overnight census 2026-09-20. An empty drawPosition advancing into a matchUp holding
 * a produced exit CLEARED that matchUp's `matchUpStatus` while leaving the `matchUpStatusCodes` and
 * `sideExitProvenance` that describe the exit in place. The matchUp then read TO_BE_PLAYED while
 * simultaneously carrying a per-side record saying side 1 had exited by default.
 *
 * The correct state is the one it has after step 1: DEFAULTED with NO winningSide, the pending
 * exit, which resolves when a PARTICIPANT arrives. The empty drawPosition came from `West|1|2`,
 * where `East|1|3`'s double walkover produced a walkover and the engine awarded it to the empty
 * seat beside it. A winner is now set only where a seat is held, so that walkover waits pending
 * in `West|1|2` too, and no empty drawPosition advances: `West|2|1` keeps its exit exactly as it
 * was. When `East|1|4` is played its loser arrives in `West|1|2` and wins it, goes on into
 * `West|2|1`, and wins the produced default there as well, with the exit's provenance still on the
 * side that exited.
 *
 * ## The cause, and why it appeared when it did
 *
 * `drawPositionPlacement` kept a propagated exit's status only when `isExit(status) && winningSide`.
 * The Migration §20 rule — *a pending exit has no `winningSide` until a participant
 * arrives* — removed the very field that test keyed on, so from that day a PENDING propagated exit
 * answered false and had its status cleared. The durable record is the provenance, and the gate now
 * asks that instead; the AWARD stays gated on a participant actually arriving, because *"awarding
 * against an empty slot asserts a winner over an opponent who does not exist"*.
 */

const seed = {
  drawProfiles: [{ drawType: COMPASS, drawSize: 8, participantsCount: 7, drawId: 'A' }],
  policyDefinitions: PRODUCED_EXIT_POLICY,
  nonRandom: 20220267,
};

function setup() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord(seed);
  tournamentEngine.setState(tournamentRecord);

  const find = (structureName: string, roundNumber: number, roundPosition: number) => {
    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    return matchUps.find(
      (m: any) =>
        m.structureName === structureName && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
    );
  };

  const enter = (matchUp: any, matchUpStatus: string) =>
    tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      drawId: matchUp.drawId,
      outcome: { matchUpStatus },
    });

  return { enter, find };
}

it('carries a produced exit into West|2|1 when East|1|2 is a DOUBLE_DEFAULT', () => {
  const { enter, find } = setup();

  expect(enter(find('East', 1, 2), DOUBLE_DEFAULT).success).toEqual(true);

  const target = find('West', 2, 1);
  expect(target.matchUpStatus).toEqual(DEFAULTED);
  expect(target.winningSide).toBeUndefined();
  // the second entry is a HOLE, not a drawPosition — see documentation/docs/concepts/draw-positions.md
  expect(target.drawPositions?.[0]).toEqual(2);
  expect(target.drawPositions?.[1]).toBeUndefined();
  expect(target.sideExitProvenance?.[1]?.previousMatchUpStatus).toEqual(DOUBLE_DEFAULT);
});

it('the produced exit in West|2|1 waits for a participant, and the one who arrives wins it', () => {
  const { enter, find } = setup();

  expect(enter(find('East', 1, 2), DOUBLE_DEFAULT).success).toEqual(true);
  expect(enter(find('East', 1, 3), DOUBLE_WALKOVER).success).toEqual(true);

  // pending: the walkover East|1|3 produced in West|1|2 has nobody to award it to, so nothing advances from it
  const feeder = find('West', 1, 2);
  expect(feeder.matchUpStatus).toEqual(WALKOVER);
  expect(feeder.winningSide).toBeUndefined();

  // ...and West|2|1 keeps its exit exactly as it was: status, records, and no winner
  let target = find('West', 2, 1);
  expect(target.drawPositions.filter(Boolean)).toEqual([2]);
  expect(target.matchUpStatus).toEqual(DEFAULTED);
  expect(target.winningSide).toBeUndefined();
  expect(target.sideExitProvenance?.[1]?.matchUpStatus).toEqual(DEFAULTED);
  expect(target.sideExitProvenance?.[1]?.previousMatchUpStatus).toEqual(DOUBLE_DEFAULT);

  // resolved: East|1|4's loser arrives in West|1|2 and wins the produced walkover...
  const eastLoserId = find('East', 1, 4).sides.find((side: any) => side.sideNumber === 2).participantId;
  expect(
    tournamentEngine.setMatchUpStatus({
      matchUpId: find('East', 1, 4).matchUpId,
      outcome: { winningSide: 1 },
      drawId: 'A',
    }).success,
  ).toEqual(true);
  expect(find('West', 1, 2).winningSide).toEqual(2);

  // ...goes on into West|2|1 on drawPosition 4, and wins the produced default there too
  target = find('West', 2, 1);
  expect(target.drawPositions).toEqual([2, 4]);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: 'A' });
  const west = drawDefinition.structures.find((s: any) => s.structureName === 'West');
  expect(west.positionAssignments.find((a: any) => a.drawPosition === 4).participantId).toEqual(eastLoserId);
  expect(target.matchUpStatus).toEqual(DEFAULTED);
  expect(target.winningSide).toEqual(2);
  expect(target.sideExitProvenance?.[1]?.matchUpStatus).toEqual(DEFAULTED);
  expect(target.sideExitProvenance?.[1]?.previousMatchUpStatus).toEqual(DOUBLE_DEFAULT);
});
