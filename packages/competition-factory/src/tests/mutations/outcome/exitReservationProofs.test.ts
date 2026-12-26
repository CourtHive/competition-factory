import { relabelledAward, retainedReservation } from '@Mutate/matchUps/outcome/plan/relabelDoubleExit';
import { pendingExitOps, unawardedExit } from '@Mutate/matchUps/outcome/plan/pendingExit';
import { afterClear, clearedMeeting } from '@Mutate/matchUps/outcome/plan/clearedMeeting';
import { restoredReservation } from '@Mutate/matchUps/outcome/plan/restoredReservation';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { planWrite } from '@Mutate/matchUps/outcome/write';
import { defined } from '@Tests/helpers/defined';
import { afterEach, expect, it } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER, DEFAULTED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCHUP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { PlanArgs, OutcomeView } from '@Mutate/matchUps/outcome/types';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
const at = (roundNumber: number, roundPosition = 1) =>
  findTarget({ roundNumber, roundPosition, structureName: 'Main' });
afterEach(() => engine.reset());

function open() {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: SINGLE_ELIMINATION, drawSize: 8 }],
    nonRandom: 1,
    setState: true,
  });
}

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
}

function input(matchUpId: string, outcome: MatchUpOutcome) {
  const args = heldClaimInput({
    prepared: storedRecord(),
    params: { drawId, matchUpId, outcome, propagateExitStatus: true },
  });
  return { ...args, write: planWrite(args.request, args.view, args.route) };
}

function match(view: OutcomeView, id: string) {
  return defined(
    view.inContextDrawMatchUps?.find((m) => m.matchUpId === id),
    'indexed match',
  );
}

function award(meeting = false) {
  open();
  enter(at(1), { matchUpStatus: DOUBLE_DEFAULT });
  if (meeting) enter(at(1, 2), { matchUpStatus: DOUBLE_DEFAULT });
  const args = input(at(1), { matchUpStatus: DOUBLE_WALKOVER });
  const { view } = args;
  const source = match(view, at(1));
  const target = match(view, at(2));
  const final = match(view, at(3));
  const marks = defined(target.sideExitProvenance, 'receipts');
  const mark = defined(marks[1], 'direct receipt');
  return { args, source, target, final, marks, mark, view };
}

type Award = ReturnType<typeof award>;
// Each broken proof starts with the same valid draw. A local relabel may
// not change a claim owned by another feeder or drop an entered result.
function checkAward(meeting: boolean, changes: Record<string, (a: Award) => void>) {
  const valid = award(meeting);
  const ops = relabelledAward(valid.args);
  expect(ops).toContainEqual(
    expect.objectContaining({ op: 'mergeSideExitProvenance', matchUpId: valid.target.matchUpId }),
  );
  for (const [name, change] of Object.entries(changes)) {
    const model = award(meeting);
    change(model);
    const before = structuredClone(model.view.inContextDrawMatchUps);
    expect(relabelledAward(model.args), name).toBeUndefined();
    expect(model.view.inContextDrawMatchUps, name).toStrictEqual(before);
  }
}
it('changes a pending award only with the original receipt and an untouched seat', () => {
  checkAward(false, {
    'active score': ({ view }) => {
      view.activeDownstream = true;
    },
    'unresolved loser': ({ view, final }) => {
      view.targets.loserMatchUpId = final.matchUpId;
    },
    'reason on source': ({ source }) => {
      source.matchUpStatusCode = 'DM';
    },
    'score on target': ({ target }) => {
      target.score = { scoreStringSide1: '6-0' };
    },
    'extra copy': ({ final, mark }) => {
      final.sideExitProvenance = { 1: { ...mark } };
    },
    'status disagrees': ({ target }) => {
      target.matchUpStatus = WALKOVER;
    },
    'award to the exiting side': ({ target }) => {
      target.winningSide = 1;
    },
    'different exit': ({ mark }) => {
      mark.matchUpStatus = WALKOVER;
    },
    'undecided peer': ({ marks, mark, final }) => {
      marks[2] = { ...mark, sourceMatchUpId: final.matchUpId };
    },
    'winner missing': ({ target }) => {
      target.winningSide = 2;
    },
    'unknown home for the winner': ({ target, marks, view, final }) => {
      target.winningSide = 2;
      target.sides = [{ sideNumber: 2, participantId: 'other' }];
      marks[2] = { sourceMatchUpId: final.matchUpId, previousMatchUpStatus: DEFAULTED };
      view.retainedReceiptKey = undefined;
    },
    'key cannot be resolved': ({ view }) => {
      view.retainedReceiptKey = undefined;
    },
  });
});

it('checks each receipt when two exits meet and rejects a broken onward path', () => {
  checkAward(true, {
    'same donor twice': ({ marks, mark }) => {
      marks[2] = { ...mark };
    },
    'earlier label differs': ({ mark }) => {
      mark.previousMatchUpStatus = DOUBLE_WALKOVER;
    },
    'no home for the donor': ({ view }) => {
      view.retainedReceiptKey = undefined;
    },
    'exit credited as winner': ({ target }) => {
      target.winningSide = 1;
    },
    'unknown winning side': ({ target }) => {
      target.winningSide = 3;
    },
    'different label arrived': ({ mark }) => {
      mark.matchUpStatus = WALKOVER;
    },
    'missing other edge': ({ view }) => {
      const previous = view.retainedReceiptKey;
      view.retainedReceiptKey = (m, n) => (n === 1 ? previous?.(m, n) : undefined);
    },
    'meeting no longer agrees': ({ target }) => {
      target.matchUpStatus = DOUBLE_WALKOVER;
    },
    'later points': ({ final }) => {
      final.score = { scoreStringSide1: '6-3' };
    },
    'unrelated copy': ({ source, final }) => {
      source.sideExitProvenance = structuredClone(final.sideExitProvenance);
    },
  });
});

it('keeps a first-match reservation only for a withdrawal and replacement of that seat in order', () => {
  const { view, target } = award();
  const structureId = target.structureId;
  Object.assign(view.targets, {
    loserLink: { linkCondition: FIRST_MATCHUP },
    loserMatchUpId: target.matchUpId,
    loserTargetDrawPosition: 2,
  });
  view.targets.source.roundNumber = 2;
  const take = { op: 'withdrawBye', structureId, drawPosition: 2 } as const;
  const put = { op: 'assignBye', byeFromPropagation: true, structureId, drawPosition: 2 } as const;
  expect(retainedReservation(view, [take, put], true)).toEqual([]);
  expect(retainedReservation(view, [put, take], true)).toBeUndefined();
  expect(retainedReservation(view, [take, { ...put, drawPosition: 3 }], true)).toBeUndefined();
});

it('can replace a waiting exit only while the same side owns the receipt', () => {
  open();
  enter(at(1), { winningSide: 1 });
  const outcome = { winningSide: 2, matchUpStatus: WALKOVER } as const;
  const first = input(at(2), outcome);
  const draw = first.drawDefinition;
  expect(pendingExitOps(first, draw)).toContainEqual(expect.objectContaining({ op: 'mergeSideExitProvenance' }));
  expect(pendingExitOps({ ...first, request: { ...first.request, winningSide: undefined } }, draw)).toBeUndefined();
  expect(
    pendingExitOps({ ...first, request: { ...first.request, score: { sets: [{ setNumber: 1 }] } } }, draw),
  ).toBeUndefined();
  expect(pendingExitOps({ ...first, view: { ...first.view, inContextDrawMatchUps: [] } }, draw)).toBeUndefined();
  enter(at(2), outcome);
  const next = input(at(2), { winningSide: 2, matchUpStatus: DEFAULTED });
  expect(pendingExitOps(next, next.drawDefinition)).toBeDefined();
  expect(unawardedExit({ ...next, route: 'winner' })).toBe(false);
  next.view.retainedReceiptKey = undefined;
  expect(pendingExitOps(next, next.drawDefinition)).toBeUndefined();
  next.view.existing.winningSide = 2;
  expect(pendingExitOps(next, next.drawDefinition)).toBeUndefined();
});

it('never treats a submitted score, a prior decision or a directed result as an unawarded exit', () => {
  open();
  enter(at(1), { winningSide: 1 });
  const first = input(at(2), { matchUpStatus: WALKOVER });
  const args: PlanArgs = {
    ...first,
    route: 'winner',
    direction: undefined,
    write: defined(first.write, 'pending exit'),
  };
  expect(unawardedExit(args)).toBe(true);
  expect(unawardedExit({ ...args, write: undefined })).toBe(false);
  expect(unawardedExit({ ...args, request: { ...args.request, score: { scoreStringSide1: '6-0' } } })).toBe(false);
  args.view.existing.winningSide = 2;
  expect(unawardedExit(args)).toBe(false);
});

it('restores only the open position beside a directly supplied exit', () => {
  const { args, target, final, source } = award();
  const { view } = args;
  const cleared: OutcomeOp = {
    op: 'clearMatchUpBye',
    matchUpId: target.matchUpId,
    drawPosition: 4,
    rederived: { matchUpStatus: DEFAULTED },
  };
  const removed = [cleared];
  const claim: PlanArgs = { ...args, request: { ...args.request, matchUpStatus: TO_BE_PLAYED } };
  expect(restoredReservation(claim, removed)).toBeUndefined();
  expect(clearedMeeting(claim, removed)).toBeUndefined();
  const rebuilt = { ...claim, rebuild: () => ({ view }) };
  const restore = () => restoredReservation(rebuilt, removed);
  expect(restore()).toBeUndefined();
  target.drawPositions = [4];
  expect(restore()).toContainEqual(
    expect.objectContaining({ op: 'setMatchUpDrawPositions', matchUpId: final.matchUpId, drawPositions: [4] }),
  );
  final.drawPositions = [4];
  expect(restore()).toBeUndefined();
  final.drawPositions = [];
  source.winnerMatchUpId = undefined;
  expect(restore()).toBeUndefined();
  source.winnerMatchUpId = target.matchUpId;
  target.winningSide = 2;
  expect(restore()).toBeUndefined();
  expect(
    afterClear({ ...claim, view: { ...view, existing: { ...view.existing, matchUpStatus: TO_BE_PLAYED } } }, []),
  ).toBeUndefined();
});

it('projects the clear before placing a restored reservation or reading the landing', () => {
  const { args, target, source } = award();
  const removed: OutcomeOp[] = [{ op: 'setSideExitProvenance', matchUpId: target.matchUpId }];
  const suffix: OutcomeOp[] = [{ op: 'stampUpdatedAt', entity: 'matchUp', id: target.matchUpId }];
  const prefixes: OutcomeOp[][] = [];
  const after = defined(
    afterClear(
      {
        ...args,
        rebuild: (ops) => {
          prefixes.push(ops);
          return { view: args.view };
        },
        project: (ops) => {
          prefixes.push(ops);
          return undefined;
        },
        landing: (ops) => {
          prefixes.push(ops);
          return undefined;
        },
      },
      removed,
    ),
    'rebuilt view',
  );
  after.project?.(suffix);
  after.landing?.(suffix, target.matchUpId, DEFAULTED);
  const result = {
    op: 'setMatchUpResult',
    matchUpId: source.matchUpId,
    matchUpStatus: TO_BE_PLAYED,
    removesWinningSide: true,
    initializesScore: true,
  };
  expect(prefixes).toStrictEqual([
    [...removed, result],
    [...removed, result, ...suffix],
    [...removed, result, ...suffix],
  ]);
});
