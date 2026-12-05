import * as outcomeDecision from '@Mutate/matchUps/outcome/decide';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { applyOwnedPlan } from '@Mutate/matchUps/outcome/apply';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cycleModifiedTournamentIds,
  deleteNotices,
  getPayloads,
  getTournamentRecords,
  setSubscriptions,
} from '@Global/state/globalState';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp } from '@Types/tournamentTypes';
import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
});

it.each([
  { subscribed: true, replay: false },
  { subscribed: false, replay: false },
  { subscribed: true, replay: true },
])('attributes a propagated walkover to its tournament ($subscribed, $replay)', ({ subscribed, replay }) => {
  if (replay) vi.spyOn(outcomeDecision, 'decideOutcomeV2').mockReturnValue({});
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }],
    nonRandom: 4000,
  });
  const other = { tournamentId: 'untouched', tournamentName: 'Other tournament' };
  tournamentEngine.setState([tournamentRecord, other]);
  const tournamentId = tournamentRecord.tournamentId;
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ tournamentId });
  const at = (roundNumber: number, roundPosition: number) =>
    matchUps.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition)!;
  const source = at(1, 1);
  const opponent = at(1, 2);
  const produced = at(2, 1);
  const final = at(3, 1);
  const { eventId, drawId, structureId } = source;
  const params = { tournamentId, drawId };
  expect(
    tournamentEngine.setMatchUpStatus({ ...params, matchUpId: opponent.matchUpId, outcome: { winningSide: 1 } })
      .success,
  ).toBe(true);
  const draw = getTournamentRecords()[tournamentId].events![0].drawDefinitions![0];
  const stored = getMatchUpsMap({ drawDefinition: draw }).drawMatchUps;
  // An older stored result can lack a time. Only matches rewritten by the next call acquire one.
  const oldSchedule = stored.find((m) => m.matchUpId === opponent.matchUpId)?.schedule;
  expect(oldSchedule?.scoredTime).toEqual(expect.any(String));
  delete oldSchedule!.scoredTime;
  const untouched = structuredClone(getTournamentRecords()[other.tournamentId]);

  const modified: { matchUp: MatchUp }[] = [];
  const draws: unknown[] = [];
  const assignments: unknown[] = [];
  const hydrated: { inContextMatchUp: HydratedMatchUp }[] = [];
  if (subscribed)
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (items) => modified.push(...items),
        [MODIFY_DRAW_DEFINITION]: (items) => draws.push(...items),
        [MODIFY_POSITION_ASSIGNMENTS]: (items) => assignments.push(...items),
        [UPDATE_INCONTEXT_MATCHUP]: (items) => hydrated.push(...items),
      },
    });
  const enter = () =>
    tournamentEngine.setMatchUpStatus({
      ...params,
      matchUpId: source.matchUpId,
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
    });
  expect(enter().success).toBe(true);
  expect(stored.find((m) => m.matchUpId === opponent.matchUpId)?.schedule?.scoredTime).toBeUndefined();
  const time = stored.find((m) => m.matchUpId === source.matchUpId)?.schedule?.scoredTime;
  expect(time).toEqual(expect.any(String));
  expect(stored.find((m) => m.matchUpId === produced.matchUpId)?.schedule?.scoredTime).toBe(time);
  expect(stored.find((m) => m.matchUpId === final.matchUpId)?.schedule?.scoredTime).toBeUndefined();
  expect(getTournamentRecords()[other.tournamentId]).toEqual(untouched);
  if (subscribed) {
    expect(modified.map((notice) => notice.matchUp.matchUpId)).toContain(final.matchUpId);
    const modifiedAward = modified.find(({ matchUp }) => matchUp.matchUpId === produced.matchUpId);
    expect(modifiedAward?.matchUp.schedule?.scoredTime).toBe(time);
    expect(draws).toHaveLength(1);
    for (const notice of [...modified, ...draws, ...assignments, ...hydrated])
      expect(notice).toMatchObject({ tournamentId, eventId, drawId, structureId });
    expect(hydrated.map(({ inContextMatchUp }) => inContextMatchUp.matchUpId).sort()).toEqual(
      [source.matchUpId, produced.matchUpId].sort(),
    );
    const awarded = hydrated.find(({ inContextMatchUp }) => inContextMatchUp.matchUpId === produced.matchUpId);
    expect(awarded?.inContextMatchUp).toMatchObject({
      matchUpStatus: WALKOVER,
      schedule: { scoredTime: time },
      sides: expect.arrayContaining([
        expect.objectContaining({
          participantId: expect.any(String),
          participant: expect.objectContaining({ participantName: expect.any(String) }),
        }),
      ]),
    });
    hydrated.length = 0;
    expect(enter().success).toBe(true);
    expect(hydrated).toEqual([]);
  }
});

it('delivers the final result of named and recorded writes only when the result changes', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], nonRandom: 72 });
  const event = tournamentRecord.events![0];
  const drawDefinition = event.drawDefinitions![0];
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const matchUp = matchUpsMap.drawMatchUps[0];
  const matchUpId = matchUp.matchUpId;
  const args = {
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    request: { matchUpId, flags: { propagateRetirementAsExit: false } },
  };
  const identity = {
    tournamentId: tournamentRecord.tournamentId,
    eventId: event.eventId,
    drawId: drawDefinition.drawId,
    structureId: drawDefinition.structures![0].structureId,
  };
  const setResult: OutcomeOp = {
    op: 'setMatchUpResult',
    matchUpId,
    matchUpStatus: WALKOVER,
    winningSide: 1,
    announcedAs: 'assignMatchUpDrawPosition',
  };
  const recorded: OutcomeOp = {
    op: 'announceRecorded',
    marks: { tournamentIds: ['*'], topics: [MODIFY_MATCHUP] },
    notices: [
      { topic: MODIFY_MATCHUP, key: matchUpId, fields: {} },
      { topic: UPDATE_INCONTEXT_MATCHUP, key: matchUpId, fields: {}, deferred: { contextless: true } },
    ],
  };
  const run = (ops: OutcomeOp[]) => {
    deleteNotices();
    cycleModifiedTournamentIds();
    expect(applyOwnedPlan({ args, shape: 'direction', ops }).success).toBe(true);
    return getPayloads({ topic: UPDATE_INCONTEXT_MATCHUP });
  };
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: () => {}, [UPDATE_INCONTEXT_MATCHUP]: () => {} } });
  const changed = run([setResult, setResult, recorded]);
  expect(changed).toHaveLength(1);
  expect(changed[0]).toMatchObject({ ...identity, inContextMatchUp: { matchUpId, winningSide: 1 } });
  expect(getPayloads({ topic: MODIFY_MATCHUP })).toEqual([expect.objectContaining(identity)]);
  expect(cycleModifiedTournamentIds()).toEqual(new Set([tournamentRecord.tournamentId]));
  const flipped = { ...matchUp, winningSide: 2 };
  const restored = { ...matchUp };
  expect(
    run([
      { op: 'replaceMatchUp', matchUpId, matchUp: flipped },
      { op: 'replaceMatchUp', matchUpId, matchUp: restored },
      recorded,
    ]),
  ).toEqual([]);
  expect(run([{ op: 'replaceMatchUp', matchUpId, matchUp: flipped }, recorded])).toEqual([
    expect.objectContaining({ ...identity, inContextMatchUp: expect.objectContaining({ matchUpId, winningSide: 2 }) }),
  ]);
});

it('routes a linked placement to the consolation structure receiving the loser', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 }],
    setState: true,
    nonRandom: 11,
  });
  const event = tournamentRecord.events![0];
  const draw = event.drawDefinitions![0];
  const destination = draw.structures!.find((s) => s.stage === 'CONSOLATION')!;
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const source = matchUps.find((m) => m.stage === 'MAIN' && m.roundNumber === 1)!;
  const assignments: unknown[] = [];
  setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: (items) => assignments.push(...items) } });
  expect(
    tournamentEngine.setMatchUpStatus({ drawId: draw.drawId, matchUpId: source.matchUpId, outcome: { winningSide: 1 } })
      .success,
  ).toBe(true);
  expect(assignments).toContainEqual(
    expect.objectContaining({
      structureId: destination.structureId,
      eventId: event.eventId,
      tournamentId: tournamentRecord.tournamentId,
      drawId: draw.drawId,
    }),
  );
});

it('attributes a round-robin tally and result to the matchUp’s group', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8 }],
    setState: true,
    nonRandom: 19,
  });
  const source = tournamentEngine.allTournamentMatchUps().matchUps[0];
  const notices: unknown[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, UPDATE_INCONTEXT_MATCHUP].map((topic) => [
        topic,
        (items: unknown[]) => notices.push(...items),
      ]),
    ),
  });
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId: source.drawId,
      matchUpId: source.matchUpId,
      outcome: { winningSide: 1 },
    }).success,
  ).toBe(true);
  expect(notices).toHaveLength(3);
  for (const notice of notices)
    expect(notice).toMatchObject({
      structureId: source.structureId,
      tournamentId: tournamentRecord.tournamentId,
      eventId: source.eventId,
      drawId: source.drawId,
    });
});
