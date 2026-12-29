import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';

import { predictSettleWork } from '@Mutate/matchUps/outcome/settleWork';
import { createWorkingView } from '@Mutate/matchUps/outcome/overlay';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPLETED, IN_PROGRESS, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

import { COMPASS } from '@Constants/drawDefinitionConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';

const writes = vi.hoisted(() => ({ count: 0 }));
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      writes.count++;
      return actual.setMatchUpState(...args);
    },
  };
});
const topics = [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS, UPDATE_INCONTEXT_MATCHUP];
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function prepare(destination: string, deciding: boolean, side = 1) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-11-08T10:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 8,
        participantsCount: destination === 'BYE' ? 6 : 8,
        drawType: COMPASS,
        eventType: TEAM,
        drawId: 'd',
      },
    ],
    nonRandom: 1,
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' }).success).toBe(true);
  const duals = tournamentEngine
    .allDrawMatchUps({ drawId: 'd', inContext: true })
    .matchUps.filter((m: any) => m.tieMatchUps && m.structureName === 'East' && m.roundNumber === 1);
  const dual = duals.find((m: any) => m.roundPosition === 2);
  if (destination === 'occupied') {
    const peer = duals.find((m: any) => m.roundPosition === 1);
    expect(playFixtureResult({ drawId: 'd', matchUpId: peer.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
      true,
    );
  }
  if (deciding) {
    for (const line of dual.tieMatchUps.slice(0, 4)) {
      expect(
        tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: line.matchUpId, outcome: { winningSide: side } })
          .success,
      ).toBe(true);
    }
  }
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps;
  const current = matchUps.find((m: any) => m.matchUpId === dual.matchUpId);
  expect(current.winningSide).toBeUndefined();
  const destinationMatchUp = matchUps.find((m: any) => m.matchUpId === current.loserMatchUpId);
  expect(destinationMatchUp.structureName).toBe('West');
  const peerSeat = destinationMatchUp.sides.find((s: any) => s.sideNumber === 1);
  expect(!!peerSeat?.bye).toBe(destination === 'BYE');
  expect(!!peerSeat?.participantId).toBe(destination === 'occupied');
  return {
    deciding,
    record: structuredClone(tournamentEngine.getTournament().tournamentRecord),
    matchUpId: dual.tieMatchUps[deciding ? 4 : 0].matchUpId,
    dualId: dual.matchUpId,
  };
}

function play(prepared: ReturnType<typeof prepare>, status: any, side: number) {
  setSubscriptions({ subscriptions: {} });
  tournamentEngine.setState(structuredClone(prepared.record));
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      topics.map((topic) => [
        topic,
        (payloads: any[]) => {
          for (const payload of payloads) notices.push(`${topic} ${canonicalJson(payload)}`);
        },
      ]),
    ),
  });
  setClock('2026-11-08T10:01:00.000Z');
  writes.count = 0;

  const { stack: _stack, ...result } = tournamentEngine.setMatchUpStatus({
    drawId: 'd',
    matchUpId: prepared.matchUpId,
    propagateExitStatus: true,
    propagateRetirementAsExit: true,
    outcome: { matchUpStatus: status, winningSide: side },
  }) as any;
  return {
    result,
    notices,
    record: canonicalJson(tournamentEngine.getTournament().tournamentRecord),
    writes: writes.count,
  };
}

it.each(['empty', 'BYE', 'occupied'])(
  'owns line exits beside a %s loser destination, preserving delivered traces',
  (destination) => {
    for (const deciding of [false, true])
      for (const status of [WALKOVER, DEFAULTED, RETIRED])
        for (const side of [1, 2]) {
          const prepared = prepare(destination, deciding, side);
          const played = play(prepared, status, side);
          expect(played.result.success).toBe(true);
          expect(played.writes).toBe(0);
          const { matchUp: line } = tournamentEngine.findMatchUp({ drawId: 'd', matchUpId: prepared.matchUpId });
          expect(line).toMatchObject({ matchUpStatus: status, winningSide: side });
          const { matchUp: dual } = tournamentEngine.findMatchUp({ drawId: 'd', matchUpId: prepared.dualId });
          expect(dual.winningSide).toBe(deciding ? side : undefined);
          expect(dual.matchUpStatus).toBe(deciding ? COMPLETED : IN_PROGRESS);
          assertResultNotices({ ...played, recordBefore: canonicalJson(prepared.record) });
        }
  },
);

it('exempts only the positively identified own line and still evaluates every individual predicate', () => {
  const prepared = prepare('empty', false);
  const tournamentRecord = prepared.record;
  const event = tournamentRecord.events[0];
  const drawDefinition = event.drawDefinitions[0];
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const inContextDrawMatchUps = getAllDrawMatchUps({
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event,
    inContext: true,
  }).matchUps!;
  const working = createWorkingView({ inContextDrawMatchUps, tournamentRecord, drawDefinition, matchUpsMap, event });
  const predict = (target = prepared.matchUpId, another = false) =>
    predictSettleWork({
      tournamentRecord,
      drawDefinition,
      inContextDrawMatchUps,
      working,
      event,
      matchUpId: target,
      loserLinked: true,
      propagateExitStatus: true,
      ops: [
        { op: 'setMatchUpResult', matchUpId: prepared.matchUpId, matchUpStatus: WALKOVER, winningSide: 1 },
        ...(another
          ? [
              {
                op: 'setMatchUpResult' as const,
                matchUpId: prepared.dualId,
                matchUpStatus: 'DEFAULTED' as const,
                winningSide: 1 as const,
              },
            ]
          : []),
      ],
    });
  expect(predict()).toEqual([]);
  expect(predict(prepared.dualId)).toHaveLength(15);
  expect(predict('absent')).toHaveLength(15);
  expect(predict(prepared.matchUpId, true)).toHaveLength(15);
  const own = inContextDrawMatchUps.find((m) => m.matchUpId === prepared.matchUpId)!;
  const parent = own.matchUpTieId;
  delete own.matchUpTieId;
  expect(predict()).toHaveLength(15);
  own.matchUpTieId = parent;
  const collectionId = own.collectionId;
  delete own.collectionId;
  expect(predict()).toHaveLength(15);
  own.collectionId = collectionId;
  const dual = inContextDrawMatchUps.find((m) => m.matchUpId === parent)!;
  const lines = dual.tieMatchUps;
  dual.tieMatchUps = lines?.filter((line) => line.matchUpId !== own.matchUpId);
  expect(predict()).toHaveLength(15);
  dual.tieMatchUps = lines;
  const later = working.matchUpsMap.drawMatchUps.find((m) => m.matchUpId !== prepared.dualId)!;
  later.matchUpStatus = TO_BE_PLAYED;
  later.schedule = { scoredTime: '2026-11-08T10:00:00.000Z' };
  expect(predict()).toContain('reconcileScoredTimes');
});
