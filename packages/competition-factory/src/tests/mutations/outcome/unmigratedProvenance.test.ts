import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { INVALID_VALUES, INVALID_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import { MUTATIONS } from '@Constants/topicConstants';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type { Tournament } from '@Types/tournamentTypes';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

afterEach(() => {
  engine.reset();
  setClock();
});

function seats(record: Tournament) {
  const event = defined(record.events, 'events')[0];
  const draw = defined(event.drawDefinitions, 'draws')[0];
  const matches = defined(matchUpsOf(defined(draw.structures, 'structures')[0]), 'matchUps');
  const seat = (round: number, position: number) =>
    defined(
      matches.find((match) => match.roundNumber === round && match.roundPosition === position),
      'seat',
    );
  return {
    drawId: draw.drawId,
    structureId: defined(draw.structures, 'structures')[0].structureId,
    source: seat(1, 1),
    paired: seat(1, 2),
    receiver: seat(2, 1),
    unrelated: seat(1, 4),
  };
}

function load(mark: 'source' | 'receiver' | 'unrelated' | 'codes') {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 5333,
    drawProfiles: [{ drawSize: 8 }],
  });
  const positions = seats(tournamentRecord);
  // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
  if (mark === 'codes') positions.source.matchUpStatusCodes = ['', 'DM'];
  else
    positions[mark].sideExitProvenance = {
      1: { sourceMatchUpId: positions.unrelated.matchUpId, previousMatchUpStatus: COMPLETED },
    };
  engine.setState(tournamentRecord);
  return {
    drawId: positions.drawId,
    matchUpId: positions.source.matchUpId,
    outcome: { winningSide: 1, matchUpStatus: WALKOVER },
  };
}

it.each(['source', 'receiver'] as const)(
  'refuses the entire score write when the %s has an unmigrated seat',
  (mark) => {
    const params = load(mark);
    const before = structuredClone(engine.getTournament().tournamentRecord);
    const notices = captureNotices(() => {
      const result = engine.setMatchUpStatus(params);
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.info).toContain('unmigrated sideExitProvenance');
    });
    expect(notices).toEqual([]);
    expect(engine.getTournament().tournamentRecord).toEqual(before);
  },
);

it.each(['source', 'receiver'] as const)('a forced score leaves only current keys on the touched %s', (mark) => {
  const params = load(mark);
  expect(engine.setMatchUpStatus({ ...params, force: true }).success).toBe(true);
  const stored = seats(engine.getTournament().tournamentRecord);
  expect(stored.source.matchUpStatus).toBe(WALKOVER);
  const keys = Object.keys(stored[mark].sideExitProvenance ?? {});
  expect(keys).not.toContain('1');
  expect(keys).not.toContain('2');
});

it.each(['source', 'receiver'] as const)(
  'a forced score with an old exit on the %s records and announces the same outcome as a clean score',
  (mark) => {
    setClock('2026-11-29T06:00:00.000Z');
    const params = load(mark);
    const marked = engine.getTournament().tournamentRecord;
    const target = seats(marked);
    target[mark].sideExitProvenance = {
      2: { matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER, sourceMatchUpId: target.unrelated.matchUpId },
    };
    target.unrelated.sideExitProvenance = { 1: { previousMatchUpStatus: COMPLETED } };
    target.unrelated.notes = 'A field following the receipt in the stored key order';
    const untouchedKeys = Object.keys(target.unrelated);
    const clean = structuredClone(marked);
    delete seats(clean)[mark].sideExitProvenance;
    const score = (record: Tournament, force: boolean) => {
      engine.setState(structuredClone(record));
      const notices = captureNotices(() => {
        expect(engine.setMatchUpStatus({ ...params, force }).success).toBe(true);
      });
      return { record: engine.getTournament().tournamentRecord, notices };
    };
    const control = score(clean, false);
    const cleanForced = score(clean, true);
    const forced = score(marked, true);
    expect(forced).toEqual(cleanForced);
    expect(forced.record).toEqual(control.record);
    // MUTATIONS also records the caller's force option; the entity notices must agree in both modes.
    expect(forced.notices.filter(({ topic }) => topic !== MUTATIONS)).toEqual(
      control.notices.filter(({ topic }) => topic !== MUTATIONS),
    );
    expect(seats(forced.record).unrelated.sideExitProvenance).toEqual(target.unrelated.sideExitProvenance);
    expect(Object.keys(seats(forced.record).unrelated)).toEqual(untouchedKeys);
  },
);

it.each([
  { callForce: true, itemForce: undefined, accepted: true },
  { callForce: false, itemForce: true, accepted: true },
  { callForce: true, itemForce: false, accepted: false },
])(
  'bulk scoring honors the per-outcome force option over the call default: $callForce/$itemForce',
  ({ callForce, itemForce, accepted }) => {
    const { drawId, matchUpId, outcome } = load('receiver');
    const record = engine.getTournament().tournamentRecord;
    const before = structuredClone(record);
    const result = engine.bulkMatchUpStatusUpdate({
      force: callForce,
      outcomes: [
        {
          ...outcome,
          drawId,
          matchUpId,
          tournamentId: record.tournamentId,
          eventId: defined(record.events, 'events')[0].eventId,
          ...(itemForce === undefined ? {} : { force: itemForce }),
        },
      ],
    });
    const after = engine.getTournament().tournamentRecord;
    if (accepted) {
      expect(result.success).toBe(true);
      expect(seats(after).source.matchUpStatus).toBe(WALKOVER);
      expect(Object.keys(seats(after).receiver.sideExitProvenance ?? {})).not.toContain('1');
    } else {
      expect(result.error).toEqual(INVALID_VALUES);
      expect(after).toEqual(before);
    }
  },
);

it('preserves an unrelated legacy seat while scoring', () => {
  const params = load('unrelated');
  const before = structuredClone(seats(engine.getTournament().tournamentRecord).unrelated);
  expect(engine.setMatchUpStatus(params).success).toBe(true);
  expect(seats(engine.getTournament().tournamentRecord).unrelated).toEqual(before);
});

it('accepts an old reason array alone and drops it on the touched match', () => {
  const params = load('codes');
  expect(engine.setMatchUpStatus(params).success).toBe(true);
  expect(seats(engine.getTournament().tournamentRecord).source).not.toHaveProperty('matchUpStatusCodes');
});

it('force leaves the stored legacy receipt intact if the requested score itself is refused', () => {
  const params = load('source');
  const before = structuredClone(engine.getTournament().tournamentRecord);
  const notices = captureNotices(() => {
    const result = engine.setMatchUpStatus({ ...params, outcome: { ...params.outcome, winningSide: 3 }, force: true });
    expect(result.error).toEqual(INVALID_WINNING_SIDE);
  });
  expect(notices).toEqual([]);
  expect(engine.getTournament().tournamentRecord).toEqual(before);
});

it.each([false, true])('public BYE writer parameters are refused before an unmigrated source (force %s)', (force) => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 5333,
    drawProfiles: [{ drawSize: 8, automated: false }],
  });
  const { source, unrelated, structureId, drawId } = seats(tournamentRecord);
  source.sideExitProvenance = { 1: { previousMatchUpStatus: COMPLETED, sourceMatchUpId: unrelated.matchUpId } };
  engine.setState(tournamentRecord);
  const before = structuredClone(engine.getTournament().tournamentRecord);
  const notices = captureNotices(() => {
    const params = { drawId, structureId, drawPosition: 1, activityAsked: true, force };
    const result = engine.assignDrawPositionBye(params);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.context?.params).toEqual(['activityAsked']);
    expect(result.info).toBeUndefined();
  });
  expect(notices).toEqual([]);
  expect(engine.getTournament().tournamentRecord).toEqual(before);
});

it.each(['source', 'receiver'] as const)('public BYE placement checks each marked %s and permits force', (mark) => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 5333,
    drawProfiles: [{ drawSize: 8, automated: false }],
  });
  const { drawId, structureId, ...positions } = seats(tournamentRecord);
  const entry = { 1: { previousMatchUpStatus: COMPLETED, sourceMatchUpId: positions.unrelated.matchUpId } } as const;
  positions[mark].sideExitProvenance = entry;
  positions.unrelated.sideExitProvenance = entry;
  engine.setState(tournamentRecord);
  const params = { drawId, structureId, drawPosition: 1 };
  const before = structuredClone(engine.getTournament().tournamentRecord);
  const notices = captureNotices(() => {
    const result = engine.assignDrawPositionBye(params);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('unmigrated sideExitProvenance');
  });
  expect(notices).toEqual([]);
  expect(engine.getTournament().tournamentRecord).toEqual(before);
  expect(engine.assignDrawPositionBye({ ...params, force: true }).success).toBe(true);
  const after = seats(engine.getTournament().tournamentRecord);
  expect(after.source.matchUpStatus).toBe(BYE);
  expect(Object.keys(after[mark].sideExitProvenance ?? {})).not.toContain('1');
  expect(after.unrelated.sideExitProvenance).toEqual(entry);
});

it('a scheduling-only write can update the time on a match carrying positional provenance', () => {
  const { drawId, matchUpId } = load('source');
  const receipt = structuredClone(seats(engine.getTournament().tournamentRecord).source.sideExitProvenance);
  expect(engine.addMatchUpScheduledTime({ drawId, matchUpId, scheduledTime: '14:00' }).success).toBe(true);
  const source = seats(engine.getTournament().tournamentRecord).source;
  expect(source.schedule?.scheduledTime).toBe('14:00');
  expect(source.sideExitProvenance).toEqual(receipt);
});

it('a direct forced write preserves the objects held by an untouched caller and restores them on refusal', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 5333,
    drawProfiles: [{ drawSize: 8 }],
  });
  const { source, unrelated } = seats(tournamentRecord);
  const original = { 1: { sourceMatchUpId: unrelated.matchUpId, previousMatchUpStatus: COMPLETED } } as const;
  source.sideExitProvenance = original;
  unrelated.sideExitProvenance = original;
  unrelated.notes = 'After the positional receipt';
  const keys = Object.keys(unrelated);
  const event = defined(tournamentRecord.events, 'events')[0];
  const drawDefinition = defined(event.drawDefinitions, 'draws')[0];
  const params = { tournamentRecord, drawDefinition, event, matchUpId: source.matchUpId, force: true };
  expect(setMatchUpStatus({ ...params, outcome: { winningSide: 3, matchUpStatus: WALKOVER } }).error).toEqual(
    INVALID_WINNING_SIDE,
  );
  expect(source.sideExitProvenance).toBe(original);
  expect(unrelated.sideExitProvenance).toBe(original);
  expect(setMatchUpStatus({ ...params, outcome: { winningSide: 1, matchUpStatus: WALKOVER } }).success).toBe(true);
  expect(source.sideExitProvenance).toBeUndefined();
  expect(unrelated.sideExitProvenance).toBe(original);
  expect(Object.keys(unrelated)).toEqual(keys);
});

it('a forced score touches only its draw in a session containing two legacy tournaments', () => {
  const params = load('source');
  const first = engine.getTournament().tournamentRecord;
  const second = mocksEngine.generateTournamentRecord({
    nonRandom: 5334,
    drawProfiles: [{ drawSize: 8 }],
  }).tournamentRecord;
  const secondMatches = seats(second);
  secondMatches.source.sideExitProvenance = {
    1: { sourceMatchUpId: secondMatches.unrelated.matchUpId, previousMatchUpStatus: COMPLETED },
  };
  const beforeFirst = structuredClone(first);
  const beforeSecond = structuredClone(second);
  engine.setState([first, second]);
  expect(engine.setTournamentId(first.tournamentId).success).toBe(true);
  expect(
    engine.setMatchUpStatus({ ...params, force: true, outcome: { ...params.outcome, winningSide: 3 } }).error,
  ).toEqual(INVALID_WINNING_SIDE);
  expect(engine.getTournament().tournamentRecord).toEqual(beforeFirst);
  expect(engine.setMatchUpStatus({ ...params, force: true }).success).toBe(true);
  expect(seats(engine.getTournament().tournamentRecord).source.sideExitProvenance).toBeUndefined();
  expect(engine.setTournamentId(second.tournamentId).success).toBe(true);
  expect(engine.getTournament().tournamentRecord).toEqual(beforeSecond);
});

it('forcing a clean placement through a double exit preserves the resulting draw and mutation notices', () => {
  setClock('2026-01-01T00:00:00Z');
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, automated: false, drawType: FIRST_MATCH_LOSER_CONSOLATION }],
    nonRandom: 1,
  });
  engine.setState(tournamentRecord, false);
  const draw = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  const main = defined(draw.structures, 'structures')[0];
  const participants = defined(tournamentRecord.participants, 'participants');
  for (const [i, pos] of [3, 4].entries()) {
    expect(
      engine.assignDrawPosition({
        drawId,
        structureId: main.structureId,
        drawPosition: pos,
        participantId: participants[i].participantId,
      }).success,
    ).toBe(true);
  }
  const contested = defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find((m) => m.structureId === main.structureId && m.roundNumber === 1 && m.drawPositions?.includes(3)),
    'double exit',
  );
  expect(
    engine.setMatchUpStatus({ drawId, matchUpId: contested.matchUpId, outcome: { matchUpStatus: DOUBLE_WALKOVER } })
      .success,
  ).toBe(true);
  const original = structuredClone(engine.getTournament().tournamentRecord);
  const place = (force: boolean) => {
    engine.setState(structuredClone(original), false);
    const notices = captureNotices(() => {
      expect(
        engine.assignDrawPositionBye({ drawId, structureId: main.structureId, drawPosition: 1, force }).success,
      ).toBe(true);
    });
    return { record: structuredClone(engine.getTournament().tournamentRecord), topics: notices.map((n) => n.topic) };
  };
  const standard = place(false);
  expect(standard.record).not.toEqual(original);
  expect(standard.topics.length).toBeGreaterThan(0);
  expect(place(true)).toEqual(standard);
});

it.each([
  ...[1, 2].map((winningSide) => ({
    outcome: { matchUpStatus: DOUBLE_DEFAULT },
    drawType: DOUBLE_ELIMINATION,
    drawSize: 4,
    winningSide,
  })),
  ...[COMPASS, DOUBLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION].flatMap((drawType) => [
    { drawType, outcome: { matchUpStatus: DEFAULTED, winningSide: 1 } },
    { drawType, outcome: { matchUpStatus: WALKOVER, winningSide: 2 } },
    { drawType, outcome: { matchUpStatus: DOUBLE_DEFAULT } },
  ]),
])(
  '$drawType: an exit that would travel onto an unmigrated match is refused, and the refusal reports no success: $outcome.matchUpStatus',
  ({
    drawType,
    outcome,
    drawSize = 8,
    winningSide = 1,
  }: {
    drawType: string;
    outcome: object;
    drawSize?: number;
    winningSide?: number;
  }) => {
    const drawId = 'refused-carry';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize, drawType, drawId }],
      setState: true,
      nonRandom: 1,
    });
    const at = (roundPosition: number) =>
      defined(
        engine
          .allDrawMatchUps({ drawId, inContext: true })
          .matchUps?.find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === roundPosition),
        'match',
      );
    const enter = (roundPosition: number, entered: object) =>
      engine.setMatchUpStatus({
        matchUpId: at(roundPosition).matchUpId,
        propagateExitStatus: true,
        outcome: entered,
        drawId,
      });
    expect(enter(1, { matchUpStatus: WALKOVER, winningSide }).success).toBe(true);

    // the receipt where the first loser waits, as an older version stored it: under the side alone
    const { tournamentRecord } = engine.getTournament();
    const { structures } = defined(tournamentRecord.events?.[0].drawDefinitions?.[0], 'draw');
    const waiting = defined(
      structures
        ?.slice(1)
        .flatMap((s) => matchUpsOf(s) ?? [])
        .find((m) => m.sideExitProvenance),
      'waiting match',
    );
    const [receipt] = Object.values(waiting.sideExitProvenance ?? {});
    waiting.sideExitProvenance = { 1: receipt };
    engine.setState(tournamentRecord);
    const before = structuredClone(engine.getTournament().tournamentRecord);

    const result = enter(2, outcome);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.success).toBeUndefined();
    expect(engine.getTournament().tournamentRecord).toEqual(before);
  },
);
