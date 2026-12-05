import { prepareDraw, type ScenarioConfig, type Step } from '@Tests/testHarness/exitPropagation/sweep';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { defined } from '@Tests/helpers/defined';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

const cases = [
  {
    seed: 20062607,
    arm: 'policyoff',
    window: '20261008b',
    steps: [5, 6, 10, 26, 28, 29],
    donorPosition: 2,
    originRound: 4,
    originPosition: 2,
  },
  {
    seed: 20101136,
    arm: 'on',
    window: '20261009cd',
    steps: [0, 1, 6, 7, 8, 9, 11, 15, 17, 19, 24, 27, 28],
    donorPosition: 1,
    originRound: 3,
    originPosition: 1,
  },
];
type Case = (typeof cases)[number];
type Schedule = { config: ScenarioConfig; arm: string; seed: number; steps: Step[] };
afterEach(() => engine.reset());

function prepareSingle(f: Case) {
  const path = new URL('../../fixtures/exitPropagation/stallScaleSchedules' + f.window + '.jsonl', import.meta.url);
  const fixtures: Schedule[] = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((row) => JSON.parse(row));
  const history = defined(
    fixtures.find((x) => x.arm === f.arm && x.seed === f.seed),
    'scoring history',
  );
  const drawId = 'one-reversed-winner';
  expect(
    prepareDraw(
      history.config,
      drawId,
      f.arm === 'policyoff' ? { progression: { doubleExitPropagateBye: false } } : undefined,
    ),
  ).toBe(true);
  const matches = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'draw matches');
  let finalRequest;
  for (const index of f.steps) {
    const step = history.steps[index];
    const target = defined(
      matches().find(
        (m) =>
          m.structureName === step.structureName &&
          m.roundNumber === step.roundNumber &&
          m.roundPosition === step.roundPosition,
      ),
      'scheduled match',
    );
    if (target.sides?.filter((s) => s.participantId).length !== 2) continue;
    const params = {
      drawId,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      propagateExitStatus: true,
      allowChangePropagation: f.arm === 'on',
    };
    if (index === f.steps.at(-1)) finalRequest = params;
    else expect(engine.setMatchUpStatus(params).success).toBe(true);
  }
  const params = defined(finalRequest, 'deciding score');
  const record = structuredClone(engine.getTournament().tournamentRecord);
  const getGeometry = (data: typeof record) => {
    const draw = defined(data.events?.[0].drawDefinitions?.[0], 'draw');
    const back = defined(
      draw.structures?.find((s) => s.structureName === 'Backdraw'),
      'backdraw',
    );
    const ms = defined(matchUpsOf(back), 'backdraw matches');
    const at = (r: number, p: number) =>
      defined(
        ms.find((m) => m.roundNumber === r && m.roundPosition === p),
        'backdraw match',
      );
    return {
      back,
      receiver: at(5, 1),
      donor: at(4, f.donorPosition),
      other: at(4, 3 - f.donorPosition),
      origin: at(f.originRound, f.originPosition),
    };
  };
  return { params, record, getGeometry };
}

it.each(cases)('a single reversed winner in double elimination preserves the other receipt, seed $seed', (f) => {
  const { params, record, getGeometry } = prepareSingle(f);
  const { back, receiver, donor, other, origin } = getGeometry(record);
  expect(donor.winnerMatchUpId).toBe(receiver.matchUpId);
  if (origin.matchUpId !== donor.matchUpId) expect(origin.winnerMatchUpId).toBe(donor.matchUpId);
  const incoming = JSON.stringify(['winner', back.structureId, donor.matchUpId]);
  const otherKey = JSON.stringify(['winner', back.structureId, other.matchUpId]);
  const untouched = JSON.stringify(receiver.sideExitProvenance?.[otherKey]);
  if (f.seed === 20062607) expect(untouched).toBeDefined();
  for (const force of [false, true]) {
    engine.setState(structuredClone(record));
    expect(engine.setMatchUpStatus({ ...params, force }).success).toBe(true);
    const after = getGeometry(engine.getTournament().tournamentRecord).receiver;
    expect(after.sideExitProvenance?.[incoming]?.sourceMatchUpId).toBe(origin.matchUpId);
    expect(JSON.stringify(after.sideExitProvenance?.[otherKey])).toBe(untouched);
    expect(Object.keys(after.sideExitProvenance ?? {})).not.toContain('1');
    expect(Object.keys(after.sideExitProvenance ?? {})).not.toContain('2');
  }
});

it.each(cases)('an ambiguous incoming seat refuses the double-elimination score atomically, seed $seed', (f) => {
  const { params, record, getGeometry } = prepareSingle(f);
  const { receiver, other } = getGeometry(record);
  const occupied = f.seed === 20062607 ? [3, 8] : [7, 10];
  other.drawPositions = occupied;
  engine.setState(record);
  const before = structuredClone(engine.getTournament().tournamentRecord);
  for (const force of [false, true]) {
    const notices = captureNotices(() => {
      const result = engine.setMatchUpStatus({ ...params, force });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.info).toContain(receiver.matchUpId);
    });
    expect(notices).toEqual([]);
    expect(engine.getTournament().tournamentRecord).toEqual(before);
  }
});

it('each double-elimination final owns its incoming winner receipt when the backdraw champion forces a decider', () => {
  const drawId = 'double-elimination-second-final';
  expect(
    prepareDraw(
      { drawType: 'DOUBLE_ELIMINATION', drawSize: 8, participantsCount: 8, seed: 2434444, propagateExitStatus: false },
      drawId,
    ),
  ).toBe(true);
  const matches = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
  const grand = defined(matches().find((m) => m.structureName === 'Main' && m.roundNumber === 4));
  const back = defined(matches().find((m) => m.structureName === 'Backdraw' && m.roundNumber === 4));
  const decider = defined(matches().find((m) => m.structureName === 'Decider'));
  for (let remaining = matches().length; remaining > 0; remaining--) {
    const ready = matches().find(
      (m) =>
        m.matchUpId !== grand.matchUpId &&
        m.matchUpId !== decider.matchUpId &&
        !m.winningSide &&
        m.matchUpStatus === 'TO_BE_PLAYED' &&
        m.sides?.filter((s) => s.participantId).length === 2,
    );
    if (!ready) break;
    expect(engine.setMatchUpStatus({ drawId, matchUpId: ready.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
      true,
    );
  }
  const finalMatches = matches();
  const backFinal = defined(finalMatches.find((m) => m.matchUpId === back.matchUpId));
  const lowerChampion = defined(backFinal.sides?.find((s) => s.sideNumber === backFinal.winningSide)?.participantId);
  const winningSide = defined(
    finalMatches.find((m) => m.matchUpId === grand.matchUpId)?.sides?.find((s) => s.participantId === lowerChampion)
      ?.sideNumber,
  );
  expect(engine.setMatchUpStatus({ drawId, matchUpId: grand.matchUpId, outcome: { winningSide } }).success).toBe(true);
  expect(
    matches()
      .find((m) => m.matchUpId === decider.matchUpId)
      ?.sides?.filter((s) => s.participantId),
  ).toHaveLength(2);
  const record = structuredClone(engine.getTournament().tournamentRecord);
  const finals = (data: typeof record) => {
    const draw = defined(data.events?.[0].drawDefinitions?.[0]);
    const main = defined(draw.structures?.find((s) => s.structureName === 'Main'));
    const deciding = defined(draw.structures?.find((s) => s.structureName === 'Decider'));
    const first = defined(matchUpsOf(main)?.find((m) => m.matchUpId === grand.matchUpId));
    const second = defined(matchUpsOf(deciding)?.find((m) => m.matchUpId === decider.matchUpId));
    const semifinal = defined(matchUpsOf(main)?.find((m) => m.winnerMatchUpId === first.matchUpId));
    return { first, second, semifinal, main, deciding, draw };
  };
  const { first, second, semifinal, main, deciding, draw } = finals(record);
  expect(first.winnerMatchUpId).toBe(second.matchUpId);
  expect(first.loserMatchUpId).toBe(second.matchUpId);
  expect(
    draw.links
      ?.filter((l) => l.source.structureId === main.structureId && l.target.structureId === deciding.structureId)
      .map((l) => l.linkType)
      .sort(),
  ).toEqual(['LOSER', 'WINNER']);
  // An imported record carries the two distinct, witnessed arrivals into their respective finals.
  first.sideExitProvenance = {
    [JSON.stringify(['winner', main.structureId, semifinal.matchUpId])]: {
      sourceMatchUpId: semifinal.matchUpId,
      previousMatchUpStatus: semifinal.matchUpStatus,
    },
  };
  second.sideExitProvenance = {
    [JSON.stringify(['winner', main.structureId, first.matchUpId])]: {
      sourceMatchUpId: first.matchUpId,
      previousMatchUpStatus: first.matchUpStatus,
    },
  };
  for (const matchUpStatus of ['RETIRED', 'COMPLETED'] as const) {
    engine.setState(structuredClone(record));
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: second.matchUpId,
        outcome: { winningSide: 2, matchUpStatus },
        propagateExitStatus: true,
      }).success,
    ).toBe(true);
    const after = finals(engine.getTournament().tournamentRecord);
    expect(after.first.sideExitProvenance).toEqual(first.sideExitProvenance);
    expect(Object.entries(after.second.sideExitProvenance ?? {})).toEqual(
      matchUpStatus === 'RETIRED' ? Object.entries(defined(second.sideExitProvenance)) : [],
    );
    expect(after.second.matchUpStatus).toBe(matchUpStatus);
    expect(after.second.winningSide).toBe(2);
  }
});
