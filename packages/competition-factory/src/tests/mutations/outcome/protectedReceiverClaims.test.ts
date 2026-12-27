import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { createWorkingView } from '@Mutate/matchUps/outcome/overlay';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { setSubscriptions } from '@Global/state/globalState';

import { oneReceiver, twoReceivers, compassArrival } from './protectedReceiverFixtures';
import { planWinnerArrivals } from '@Mutate/matchUps/outcome/plan/directionOps';
import { objectGraph } from '@Tests/testHarness/outcome/objectGraph';
import { planWrite } from '@Mutate/matchUps/outcome/write';
import { afterEach, expect, it, vi } from 'vitest';
import { setClock } from '@Tools/clock';

import type { RecordedCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { WALKOVER, DEFAULTED } from '@Constants/matchUpStatusConstants';
import type { ProjectOutcome } from '@Mutate/matchUps/outcome/types';
import type { HydratedMatchUp } from '@Types/hydrated';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function input(call: RecordedCall) {
  const args = heldClaimInput(call);
  const write = planWrite(args.request, args.view, args.route);
  const recorder = vi.fn(() => undefined);
  // The winner-edge key for a second award is bound to the feeder as
  // placed by the first. Project on a private overlay, as the caller does.
  const project: ProjectOutcome = (prefix) => {
    const { drawDefinition, view } = args;
    const working = createWorkingView({
      drawDefinition,
      matchUpsMap: getMatchUpsMap({ drawDefinition }),
      inContextDrawMatchUps: view.inContextDrawMatchUps!,
      structural: view.structural,
    });
    return working.apply(prefix).error ? undefined : working;
  };
  const plan = () => planWinnerArrivals({ ...args, write, project, recordWhole: recorder });
  const at = (name: string, round: number, position: number): HydratedMatchUp => {
    const structure = args.drawDefinition.structures!.find((s) => s.structureName === name)!;
    return args.view.inContextDrawMatchUps!.find(
      (m) => m.structureId === structure.structureId && m.roundNumber === round && m.roundPosition === position,
    )!;
  };
  return { args, plan, recorder, at };
}

type Input = ReturnType<typeof input>;
function check(call: RecordedCall, breakClaim: (ctx: Input) => void) {
  const current = input(call);
  const original = current.plan();
  expect(original?.length, 'admitted before perturbation').toBeGreaterThan(0);
  expect(current.recorder).not.toHaveBeenCalled();
  breakClaim(current);
  const before = JSON.stringify(objectGraph(current.args.drawDefinition));
  expect(current.plan(), 'rejected with whole-call and nested recorders disabled').toBeUndefined();
  expect(
    JSON.stringify(objectGraph(current.args.drawDefinition)) === before,
    'rejected planning preserves the draw',
  ).toBe(true);
  const recovery = input(call);
  expect(recovery.plan(), 'original input recovers the same ordered writes').toStrictEqual(original);
  expect(recovery.recorder).not.toHaveBeenCalled();
}

const oneFailures: [string, (ctx: Input) => void][] = [
  [
    'an unmigrated positional receipt in the stored draw',
    ({ args }) => {
      const receiver = args.drawDefinition.structures!.find((s) => s.structureName === 'Consolation')!;
      const match = matchUpsOf(receiver)!.find((m) => m.roundNumber === 2 && m.roundPosition === 2)!;
      const origin = Object.values(match.sideExitProvenance!)[0];
      expect(origin).toBeDefined();
      match.sideExitProvenance = { 1: origin };
    },
  ],
  [
    'a missing onward pointer at the resulting award',
    ({ args }) => {
      const receiver = args.drawDefinition.structures!.find((s) => s.structureName === 'Consolation')!;
      const match = matchUpsOf(receiver)!.find((m) => m.roundNumber === 2 && m.roundPosition === 2)!;
      expect(match.winnerMatchUpId).toBeDefined();
      delete match.winnerMatchUpId;
    },
  ],
  [
    'a collection-line projection',
    ({ args }) => {
      args.view.line = { dualMatchUpId: 'parent', autoCalcDisabled: true, dualRewrite: { scoreReported: false } };
    },
  ],
  [
    'independently active downstream play',
    ({ args }) => {
      args.view.activeDownstream = true;
    },
  ],
  [
    'a carrier different from the losing participant at the named feeder',
    ({ at }) => {
      const on = at('Consolation', 2, 2);
      const carrier = on.sides!.find((s) => s.sideNumber === 1)!;
      expect(carrier.participantId).toBeDefined();
      carrier.participantId = 'another-carrier';
    },
  ],
  [
    'a stored winner edge to a different receiver',
    ({ at }) => {
      at('Main', 1, 3).winnerMatchUpId = at('Consolation', 2, 2).matchUpId;
    },
  ],
  [
    'a named feeder whose stored loser edge points elsewhere',
    ({ at }) => {
      at('Main', 2, 1).loserMatchUpId = at('Consolation', 3, 1).matchUpId;
    },
  ],
  [
    'a default mark claiming an incompatible prior walkover',
    ({ at }) => {
      at('Consolation', 2, 2).sideExitProvenance![1].previousMatchUpStatus = WALKOVER;
    },
  ],
  [
    'a qualifier on the free linked assignment',
    ({ args }) => {
      const structure = args.drawDefinition.structures!.find((s) => s.structureName === 'Consolation')!;
      positionAssignmentsOf(structure)!.find((a) => a.drawPosition === 6)!.qualifier = true;
    },
  ],
  [
    'an additional mark on the arriving side',
    ({ at }) => {
      const receiver = at('Consolation', 2, 2);
      receiver.sideExitProvenance = {
        ...receiver.sideExitProvenance,
        2: { sourceMatchUpId: 'competing-origin', previousMatchUpStatus: WALKOVER, matchUpStatus: WALKOVER },
      };
    },
  ],
  [
    'a played score on the onward landing',
    ({ at }) => {
      at('Consolation', 3, 1).score = { sets: [{ side1Score: 1, side2Score: 0 }] };
    },
  ],
];

it('does not follow or supply a missing onward pointer at the unplayed opposite feeder', () => {
  const current = input(oneReceiver());
  const original = current.plan();
  expect(original?.length).toBeGreaterThan(0);
  const receiver = current.args.drawDefinition.structures!.find((s) => s.structureName === 'Consolation')!;
  const match = matchUpsOf(receiver)!.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
  expect(match.winnerMatchUpId).toBeDefined();
  delete match.winnerMatchUpId;
  const before = objectGraph(current.args.drawDefinition);
  expect(current.plan()).toStrictEqual(original);
  expect(current.recorder).not.toHaveBeenCalled();
  expect(objectGraph(current.args.drawDefinition)).toStrictEqual(before);
});

it.each(oneFailures)('the one-receiver claim yields to %s', (_why, change) => check(oneReceiver(), change));

it('requires the second produced award to have an empty exiting seat', () =>
  check(twoReceivers(), ({ at }) => {
    const second = at('Main', 3, 1);
    expect(second.sideExitProvenance?.[1]?.matchUpStatus).toBe(WALKOVER);
    const seat = second.sides!.find((s) => s.sideNumber === 1);
    if (seat) seat.participantId = 'already-present';
    else second.sides!.push({ sideNumber: 1, participantId: 'already-present' });
  }));

it('requires the carried mark on the intervening BYE to agree with the receiver', () =>
  check(compassArrival(false), ({ at }) => {
    const bye = at('West', 1, 1);
    const mark = Object.values(bye.sideExitProvenance!)[0];
    expect(mark.matchUpStatus).toBe(WALKOVER);
    mark.matchUpStatus = DEFAULTED;
  }));

it('leaves a protected winner placement to the recorded write when a third feeder points to the same receiver', () =>
  check(twoReceivers(), ({ at }) => {
    const source = at('Main', 1, 4);
    const receiver = at('Main', 2, 2);
    expect(source.winnerMatchUpId).toBe(receiver.matchUpId);
    const outsider = at('Main', 1, 5);
    expect(outsider.winnerMatchUpId).not.toBe(receiver.matchUpId);
    outsider.winnerMatchUpId = receiver.matchUpId;
  }));

it('leaves a protected placement untouched when the participant assignment no longer agrees with the feeder', () =>
  check(twoReceivers(), ({ args, at }) => {
    const source = at('Main', 1, 4);
    const winner = source.sides!.find((side) => side.sideNumber === args.request.winningSide)!;
    const structure = args.drawDefinition.structures!.find((s) => s.structureId === source.structureId)!;
    const assigned = positionAssignmentsOf(structure)!.find((a) => a.drawPosition === winner.drawPosition)!;
    expect(assigned.participantId).toBe(winner.participantId);
    assigned.participantId = 'someone-else';
  }));

it('P9 declines a one-position double exit whose two origins were stripped', () =>
  check(twoReceivers(), ({ at }) => {
    const donor = at('Main', 2, 1);
    donor.drawPositions = donor.drawPositions!.slice(0, 1);
    delete donor.sideExitProvenance;
  }));
