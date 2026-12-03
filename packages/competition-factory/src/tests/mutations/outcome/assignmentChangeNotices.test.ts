import { getTournamentRecords, setSubscriptions, deleteNotices, getPayloads } from '@Global/state/globalState';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as family from '@Mutate/matchUps/outcome/plan/teamFinalLine';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { applyOwnedPlan } from '@Mutate/matchUps/outcome/apply';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import { TEAM } from '@Constants/matchUpTypes';
import {
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
});

it.each([
  { drawType: FEED_IN_CHAMPIONSHIP, replay: false, subscribed: true },
  { drawType: FEED_IN_CHAMPIONSHIP, replay: true, subscribed: true },
  { drawType: ROUND_ROBIN, replay: false, subscribed: true },
  { drawType: ROUND_ROBIN, replay: true, subscribed: true },
  { drawType: FEED_IN_CHAMPIONSHIP, replay: false, subscribed: false },
])(
  'announces and stamps the structure whose assignments changed in $drawType (replay $replay, subscribed $subscribed)',
  ({ drawType, replay, subscribed }) => {
    if (replay) vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawSize: 8 }],
      setState: true,
      nonRandom: 11,
    });
    const { tournamentId } = tournamentRecord;
    const source = tournamentEngine
      .allTournamentMatchUps()
      .matchUps.find((m) => m.roundNumber === 1 && m.stage === 'MAIN')!;
    const { drawId, matchUpId, eventId } = source;
    const draw: DrawDefinition = getTournamentRecords()[tournamentId].events![0].drawDefinitions![0];
    const group = (s: Structure) => structuresOf(s)?.find(({ structureId }) => structureId === source.structureId);
    const destination =
      drawType === ROUND_ROBIN
        ? draw.structures!.flatMap((s) => group(s) ?? [])[0]
        : draw.structures!.find((s) => s.stage === 'CONSOLATION')!;
    const notices: unknown[] = [];
    if (subscribed)
      setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: (items) => notices.push(...items) } });
    const actions = [
      { outcome: { winningSide: 1 } },
      { outcome: { winningSide: 2 }, allowChangePropagation: true },
      { outcome: {}, removeScore: true },
    ] as const;
    for (const action of actions) {
      const previous = structuredClone(positionAssignmentsOf(destination));
      const oldStamp = destination.updatedAt;
      const oldDrawStamp = draw.updatedAt;
      notices.length = 0;
      expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, ...action }).success).toBe(true);
      const assignments = positionAssignmentsOf(destination);
      expect(assignments).not.toEqual(previous);
      if (subscribed)
        expect(notices).toEqual([
          expect.objectContaining({
            drawId,
            eventId,
            tournamentId,
            structureId: destination.structureId,
            positionAssignments: assignments,
          }),
        ]);
      expect(new Date(destination.updatedAt!).valueOf()).toBeGreaterThan(new Date(oldStamp ?? 0).valueOf());
      expect(new Date(draw.updatedAt!).valueOf()).toBeGreaterThan(new Date(oldDrawStamp ?? 0).valueOf());
    }
  },
);

it('announces a silent BYE withdrawal once and leaves a repeated empty withdrawal untouched', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], nonRandom: 72 });
  const event = tournamentRecord.events![0];
  const drawDefinition = event.drawDefinitions![0];
  const structure = drawDefinition.structures![0];
  const assignment = positionAssignmentsOf(structure)![0];
  delete assignment.participantId;
  Object.assign(assignment, { bye: true, byeFromPropagation: true });
  const structureId = structure.structureId;
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const args = {
    request: { matchUpId: matchUpsMap.drawMatchUps[0].matchUpId, flags: { propagateRetirementAsExit: false } },
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
  };
  const withdrawal: OutcomeOp = {
    op: 'withdrawBye',
    drawPosition: assignment.drawPosition,
    structureId,
    announcesAssignments: false,
  };
  setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: () => {} } });
  const run = () => {
    deleteNotices();
    expect(applyOwnedPlan({ args, shape: 'direction', ops: [withdrawal, withdrawal] }).success).toBe(true);
    return getPayloads({ topic: MODIFY_POSITION_ASSIGNMENTS });
  };
  expect(run()).toEqual([
    expect.objectContaining({
      structureId,
      eventId: event.eventId,
      drawId: drawDefinition.drawId,
      tournamentId: tournamentRecord.tournamentId,
      positionAssignments: positionAssignmentsOf(structure),
    }),
  ]);
  expect(assignment).toEqual({ drawPosition: withdrawal.drawPosition });
  const stamp = structure.updatedAt;
  expect(stamp).toBeDefined();
  expect(run()).toEqual([]);
  expect(structure.updatedAt).toBe(stamp);
});

it.each([
  { drawType: FEED_IN_CHAMPIONSHIP, replay: false },
  { drawType: FEED_IN_CHAMPIONSHIP, replay: true },
  { drawType: SINGLE_ELIMINATION, replay: false },
  { drawType: SINGLE_ELIMINATION, replay: true },
])(
  'sends no assignment notice when a scoring call changes no assignments in $drawType (replay $replay)',
  ({ drawType, replay }) => {
    if (replay) vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawSize: 8 }],
      setState: true,
      nonRandom: 11,
    });
    const { drawId, matchUpId } = tournamentEngine
      .allTournamentMatchUps()
      .matchUps.find((m) => m.roundNumber === 1 && m.stage === 'MAIN')!;
    const outcome = (scoreString: string) =>
      mocksEngine.generateOutcomeFromScoreString({ scoreString, winningSide: 1 }).outcome;
    // the first result places the fed loser; the calls measured below keep the same winner
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: outcome('6-1 6-1') }).success).toBe(true);
    const draw: DrawDefinition = getTournamentRecords()[tournamentRecord.tournamentId].events![0].drawDefinitions![0];
    const stored = () => JSON.stringify(draw.structures!.map(positionAssignmentsOf));
    const notices: unknown[] = [];
    setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: (items) => notices.push(...items) } });
    const calls =
      drawType === FEED_IN_CHAMPIONSHIP
        ? [{ outcome: outcome('6-2 6-2') }]
        : [{ outcome: outcome('6-2 6-2') }, { outcome: {}, removeScore: true }];
    for (const call of calls) {
      const previous = stored();
      notices.length = 0;
      expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, ...call }).success).toBe(true);
      expect(stored()).toBe(previous);
      expect(notices).toEqual([]);
    }
  },
);

it.each([
  { recorded: false, native: [true] },
  { recorded: true, native: [false] },
])('announces the backdraw a deciding TEAM line places its loser into (recorded $recorded)', ({ recorded, native }) => {
  const drawId = 'd';
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawType: DOUBLE_ELIMINATION,
        drawSize: 8,
        participantsCount: 2,
        eventType: TEAM,
        tieFormat: resolveTieFormat('USTA_COLLEGE'),
      },
    ],
    nonRandom: 1,
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const target = { structureName: 'Main', roundNumber: 3, roundPosition: 1 };
  const outcome = { winningSide: 1 };
  for (const singlesLine of [0, 1, 2]) {
    const matchUpId = findTarget({ ...target, singlesLine });
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
  }
  const draw: DrawDefinition = getTournamentRecords()[tournamentRecord.tournamentId].events![0].drawDefinitions![0];
  const back = draw.structures!.find((s) => s.stage === 'CONSOLATION')!;
  const unchanged = draw.structures!.filter((s) => s !== back);
  const others = () => JSON.stringify(unchanged.map(positionAssignmentsOf));
  const previous = structuredClone(positionAssignmentsOf(back));
  const otherAssignments = others();
  const oldStamp = back.updatedAt;
  const notices: unknown[] = [];
  setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: (items) => notices.push(...items) } });
  const planner = vi.spyOn(family, 'teamFinalLine');
  if (recorded) planner.mockReturnValue(undefined);
  const matchUpId = findTarget({ ...target, singlesLine: 3 });
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
  // the native program wrote the call, or it abstained to the recorder
  expect(planner.mock.results.map(({ value }) => !!value?.ops)).toEqual(native);
  expect(positionAssignmentsOf(back)).not.toEqual(previous);
  expect(others()).toBe(otherAssignments);
  expect(notices).toEqual([
    expect.objectContaining({
      drawId,
      structureId: back.structureId,
      positionAssignments: positionAssignmentsOf(back),
    }),
  ]);
  expect(new Date(back.updatedAt!).valueOf()).toBeGreaterThan(new Date(oldStamp ?? 0).valueOf());
});
