import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { compareHeldClaims } from '@Tests/testHarness/outcome/compareHeldClaims';
import { prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { replayStalls } from '@Tests/testHarness/exitPropagation/stallCount';
import * as claims from '@Mutate/matchUps/outcome/plan/standingReservation';
import { setSubscriptions } from '@Global/state/globalState';

import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { readFileSync } from 'node:fs';

// constants and types
import { COMPLETED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { Tournament } from '@Types/tournamentTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });

  setClock();
});

function correction(seed: number, step: number, allowChangePropagation: boolean, propagateExitStatus: boolean) {
  return prepareCall(() => {
    const name = allowChangePropagation ? 'censusF1FeedSchedules20261011' : 'stallScaleSchedules20261009cd';
    const file = new URL('../../fixtures/exitPropagation/' + name + '.jsonl', import.meta.url);
    const scenario = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .find((row) => row.seed === seed);
    const drawId = 'held-reservation';
    const { replay } = replayStalls({
      drawId,
      scenario: { ...scenario, steps: scenario.steps.slice(0, step) },
      allowChangePropagation,
    });
    expect(replay.counts.scheduleAttempted).toBe(step);
    const request = scenario.steps[step];
    const structures = engine.getTournament().tournamentRecord.events![0].drawDefinitions![0].structures!;
    const source = matchUpsOf(structures.find((s) => s.structureName === request.structureName)!)!.find(
      (m) => m.roundNumber === request.roundNumber && m.roundPosition === request.roundPosition,
    )!;
    expect(source).toMatchObject({ matchUpStatus: COMPLETED, winningSide: request.outcome.winningSide });
    return {
      drawId,
      matchUpId: source.matchUpId,
      outcome: request.outcome,
      allowChangePropagation,
      propagateExitStatus,
    };
  });
}

function consolationOf(record: Tournament) {
  return record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Consolation')!;
}

it.each([
  [20460202, 25, true, true],
  [20486698, 26, true, false],
  [20117658, 13, false, true],
] as const)(
  'keeps the marked first-match reservation and the opposing seat for %i',
  (seed, step, allowChangePropagation, propagateExitStatus) => {
    const call = correction(seed, step, allowChangePropagation, propagateExitStatus);
    const after = compareHeldClaims(call, true);
    expect(consolationOf(after)).toEqual(consolationOf(call.prepared));
    const main = after.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Main')!;
    expect(matchUpsOf(main)!.find((m) => m.matchUpId === call.params.matchUpId)?.matchUpStatus).toBe(WALKOVER);
  },
);

it('leaves a pre-existing unmarked consolation BYE in its original form', () => {
  const call = correction(20486698, 26, true, false);
  const seat = positionAssignmentsOf(consolationOf(call.prepared))!.find((a) => a.drawPosition === 1)!;
  expect(seat.byeFromPropagation).toBe(true);
  delete seat.byeFromPropagation;
  const after = compareHeldClaims(call, false);
  expect(consolationOf(after)).toEqual(consolationOf(call.prepared));
});

it.each(['main winner', 'opposing advance'] as const)('requires the %s at its claimed position', (gap) => {
  const call = correction(20460202, 25, true, true);
  const input = heldClaimInput(call);
  const { view } = input;
  expect(claims.relabelKeepsReservation(input)).toBe(true);
  const matches = view.inContextDrawMatchUps!;
  const home = matches.find((m) => m.matchUpId === view.targets.loserMatchUpId)!;
  const targetId = gap === 'main winner' ? view.targets.winnerMatchUpId : home.winnerMatchUpId;
  const target = matches.find((m) => m.matchUpId === targetId)!;
  const participantId =
    gap === 'main winner' ? view.targets.sideParticipantIds[2] : home.sides!.find((s) => !s.bye)!.participantId;
  const seat = target.sides!.find((s) => s.participantId === participantId)!;
  delete seat.participantId;
  expect(claims.relabelKeepsReservation(input)).toBe(false);
});
