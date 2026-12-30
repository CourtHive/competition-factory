import { expectTeamWinnerRefused } from '@Tests/testHarness/outcome/manualTeamWinner';
import { deleteNotices, setSchemaWriteMode, setSubscriptions } from '@Global/state/globalState';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { expectStoredResult } from '@Tests/testHarness/outcome/directionFixtures';

import { addNotice, setCapturedClock, setCapturedStamps, setDeepCopy } from '@Global/state/globalState';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { notifySubscribers } from '@Global/state/notifySubscribers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClock, withCapturedClock } from '@Tools/clock';
import { isLucky } from '@Query/drawDefinition/isLucky';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants and types
import { AD_HOC, ROUND_ROBIN, LUCKY_DRAW, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

import { BRIDGE, NATIVE, type SchemaWriteMode } from '@Constants/schemaWriteModeConstants';

import { WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
  MODIFY_MATCHUP,
} from '@Constants/topicConstants';

const { DOMINANT_DUO } = tieFormatConstants;

const writes = vi.hoisted(() => ({ count: 0, tallyFormats: [] as (string | undefined)[] }));
vi.mock('@Mutate/drawDefinitions/matchUpGovernor/updateAssignmentParticipantResults', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    updateAssignmentParticipantResults(args: any) {
      writes.tallyFormats.push(args.matchUpFormat);
      return actual.updateAssignmentParticipantResults(args);
    },
  };
});
vi.mock('@Mutate/matchUps/outcome/plan/tallyOps', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    groupTally(group: any, call: any) {
      writes.tallyFormats.push(group.matchUpFormat);
      return actual.groupTally(group, call);
    },
  };
});
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { inDraftWrites } = await import('@Global/state/withDraftWrites');
  return {
    ...actual,
    setMatchUpState(...args: any[]) {
      // a write to a copy of the record is a recorded call's reading of v1 (`plan/recordedCall.ts`): v1 was not asked
      if (!inDraftWrites()) writes.count++;
      return actual.setMatchUpState(...args);
    },
  };
});
const topics = [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS, UPDATE_INCONTEXT_MATCHUP];
const won = (matchUpFormat?: string) =>
  generateOutcomeFromScoreString({
    scoreString: matchUpFormat === 'SET1-S:8/TB7' ? '8-1' : '6-1 6-1',
    winningSide: 1,
    matchUpFormat,
  }).outcome;

type Recipe = {
  eventType: 'SINGLES' | 'DOUBLES' | 'TEAM';
  drawType: typeof AD_HOC | typeof ROUND_ROBIN | typeof LUCKY_DRAW;
  roundsCount: number;
  action: 'first' | 'deciding' | 'correct' | 'clear' | 'dual';
  reversed: boolean;
  drawSize?: number;
};

function prepare(recipe: Recipe) {
  setClock('2026-11-08T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        eventType: recipe.eventType,
        drawType: recipe.drawType,
        ...(recipe.drawType === AD_HOC ? { roundsCount: recipe.roundsCount } : {}),
        drawSize: recipe.drawSize ?? (recipe.drawType === ROUND_ROBIN ? 8 : 4),
        ...(recipe.drawType === ROUND_ROBIN ? { participantsCount: 6 } : {}),
        drawId: 'd',
        automated: true,
        ...(recipe.eventType === 'TEAM' ? { tieFormat: resolveTieFormat(DOMINANT_DUO) } : {}),
      },
    ],
    policyDefinitions: { scoring: { requireParticipantsForScoring: false } },
    nonRandom: 73,
    setState: true,
  });
  expect(generated.success, JSON.stringify(generated)).toEqual(true);
  if (recipe.eventType === 'TEAM')
    expect(generateAndAttachLineUps(tournamentEngine, { drawId: 'd', useDefaultEventRanking: true }).success).toEqual(
      true,
    );
  const matchUp = tournamentEngine
    .allDrawMatchUps({ drawId: 'd', inContext: true })
    .matchUps.find((m) => !m.collectionId);
  const line = recipe.eventType === 'TEAM' && recipe.action !== 'dual';
  let matchUpId = line ? matchUp.tieMatchUps[0].matchUpId : matchUp.matchUpId;
  const targetOutcome = () =>
    won(line ? matchUp.tieMatchUps.find((m) => m.matchUpId === matchUpId)?.matchUpFormat : undefined);
  if (recipe.action === 'deciding') {
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: targetOutcome() }).success).toEqual(
      true,
    );
    matchUpId = matchUp.tieMatchUps[1].matchUpId;
  }
  if (recipe.action === 'correct' || recipe.action === 'clear')
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: targetOutcome() }).success).toEqual(
      true,
    );
  // The draw notice must stamp a structure that has no match results.
  const structureId = 'untouched-sibling';
  expect(tournamentEngine.addVoluntaryConsolationStructure({ drawId: 'd', structureId }).success).toBe(true);
  const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const draw = prepared.events[0].drawDefinitions[0];
  expect(draw.structures.some((s) => s.structureId === structureId)).toBe(true);
  if (recipe.reversed) {
    for (const structure of draw.structures) {
      structure.matchUps?.reverse();
      for (const group of structure.structures ?? []) group.matchUps?.reverse();
    }
  }
  let outcome: any = targetOutcome();
  if (recipe.action === 'clear') outcome = { matchUpStatus: TO_BE_PLAYED };
  if (recipe.action === 'correct') outcome = { matchUpStatus: WALKOVER, winningSide: 2 };
  if (recipe.action === 'dual') expectTeamWinnerRefused({ drawId: 'd', matchUpId, outcome });
  return {
    manual: recipe.action === 'dual',
    prepared,
    matchUpId,
    outcome,
    deciding: recipe.action === 'deciding',
    line,
  };
}

type Context = 'engine' | 'buffered' | 'draw-only' | 'no-ledger' | 'uncaptured';

function expectTallyScore(
  tally: any,
  side: number,
  { line, deciding, outcome }: ReturnType<typeof prepare>,
  team: boolean,
) {
  if (line) {
    const lines = deciding ? 2 : 1;
    expect(tally.tieMatchUpsWon).toBe(side === 1 ? lines : 0);
    expect(tally.tieMatchUpsLost).toBe(side === 2 ? lines : 0);
  }
  if (!side || !outcome.winningSide) {
    expect(tally).toMatchObject({ setsWon: 0, gamesWon: 0, pointsWon: 0 });
  } else if (outcome.score?.scoreStringSide1 === '[10-7]') {
    if (line) expect(tally.gamesWon).toBe(side === 1 ? 1 : 0);
    else expect(tally.pointsWon).toBe(side === 1 ? 10 : 7);
    if (!line) expect(tally.standingsPoints).toBe(side === 1 ? 11 : 2);
  } else if (outcome.score?.scoreStringSide1 === '6-1 6-1' && !team) {
    expect(tally.gamesWon).toBe(side === 1 ? 12 : 2);
    expect(tally.setsWon).toBe(side === 1 ? 2 : 0);
  }
}

// These fixtures contain at most one match that can count in this group.
// A first line counts toward the tie but cannot yet decide it.
function expectStandings(fixture: ReturnType<typeof prepare>, record: string) {
  const { outcome, matchUpId, deciding, line } = fixture;
  const draw = fixture.prepared.events[0].drawDefinitions[0];
  const initial = draw.structures[0].structures?.[0] ?? draw.structures[0];
  const parent = initial.matchUps.find(
    (m) => m.matchUpId === matchUpId || m.tieMatchUps?.some((l) => l.matchUpId === matchUpId),
  );
  const root = JSON.parse(record).events[0].drawDefinitions[0].structures[0];
  const assignments = (root.structures?.[0] ?? root).positionAssignments;
  const roster = (rows: any[]) => rows.map((a) => [a.participantId, a.drawPosition, a.marker]);
  expect(roster(assignments)).toEqual(roster(initial.positionAssignments));
  if (draw.drawType === LUCKY_DRAW) {
    expect(assignments).toEqual(initial.positionAssignments);
    return;
  }
  const players = [1, 2].map(
    (side) =>
      parent.sides?.find((s) => s.sideNumber === side)?.participantId ??
      initial.positionAssignments.find((a) => a.drawPosition === parent.drawPositions[side - 1])?.participantId,
  );
  expect(players.every(Boolean)).toBe(true);
  const winner = line && !deciding ? undefined : outcome.winningSide;
  for (const { participantId, tally } of assignments) {
    const side = players.indexOf(participantId) + 1;
    if (!side && !tally && parent.drawPositions) continue;
    const wonMatch = !!winner && side === winner;
    const lostMatch = !!winner && side === 3 - winner;
    expect(tally).toMatchObject({ matchUpsWon: Number(wonMatch), matchUpsLost: Number(lostMatch) });
    expectTallyScore(tally, side, fixture, !!parent.tieMatchUps);
  }
}

function play(
  fixture: ReturnType<typeof prepare>,
  schema: SchemaWriteMode,
  context: Context = 'engine',
  request: Record<string, unknown> = {},
) {
  setSchemaWriteMode(schema);

  if (context === 'engine' || context === 'buffered')
    expect(tournamentEngine.setState(structuredClone(fixture.prepared)).success).toEqual(true);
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
  setClock('2026-11-08T00:01:00.000Z');
  if (context === 'buffered') {
    for (const topic of topics) {
      addNotice({ topic, key: 'retained-prior', payload: { prior: topic } });
      addNotice({ topic, key: 'd', payload: { drawId: 'd', prior: topic } });
    }
  }
  writes.count = 0;
  writes.tallyFormats = [];
  const params = {
    ...request,
    drawId: 'd',
    matchUpId: fixture.matchUpId,
    outcome: fixture.outcome,
    ...(fixture.manual && { disableAutoCalc: true }),
  };
  let returned;
  const roots = structuredClone(fixture.prepared);
  if (context === 'engine' || context === 'buffered') {
    returned = tournamentEngine.setMatchUpStatus(params);
  } else {
    const event = roots.events[0];
    const run = () => {
      const result = setMatchUpStatus({
        ...params,
        drawDefinition: event.drawDefinitions[0],
        tournamentRecord: context === 'draw-only' ? undefined : roots,
        event: context === 'draw-only' ? undefined : event,
      });
      notifySubscribers();
      return result;
    };
    if (context === 'no-ledger') setCapturedClock(Date.parse('2026-11-08T00:01:00.000Z'));
    returned = context === 'draw-only' ? withCapturedClock(run) : run();
    setCapturedClock(undefined);
  }
  const { stack: _stack, ...result } = returned;
  const record = canonicalJson(
    context === 'engine' || context === 'buffered' ? tournamentEngine.getTournament().tournamentRecord : roots,
  );
  if (result.success) {
    expectStoredResult(record, fixture.matchUpId, fixture.outcome);
    expectStandings(fixture, record);
    const fresh = notices.filter((n) => !JSON.parse(n.slice(n.indexOf(' ') + 1)).prior);
    if (context === 'buffered') expect(notices.length - fresh.length).toBe(2 * topics.length);
    expect(
      fresh.some(
        (n) =>
          n.startsWith(MODIFY_MATCHUP + ' ') &&
          JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)).matchUp.matchUpId === fixture.matchUpId,
      ),
    ).toBe(true);
    if (context !== 'draw-only')
      assertResultNotices({ recordBefore: canonicalJson(fixture.prepared), record, notices: fresh });
  }
  return {
    result,
    notices,
    record,
    writes: writes.count,
    tallyFormats: [...writes.tallyFormats],
  };
}

afterEach(() => {
  setSchemaWriteMode(NATIVE);
  setSubscriptions({ subscriptions: {} });
  setClock();
  setCapturedClock(undefined);
  setCapturedStamps(undefined);
});

const singles: Recipe = { eventType: 'SINGLES', drawType: AD_HOC, roundsCount: 3, action: 'first', reversed: true };

it.each(['buffered', 'draw-only', 'no-ledger', 'uncaptured'] as const)(
  'multi-round tally preserves %s context, records and delivered notices',
  (context) => {
    const fixture = prepare(singles);
    const played = play(fixture, NATIVE, context);
    expect(played.result.success).toEqual(true);
    // with no stamp ledger (no captured instant, or one captured without it) the call is recorded off v1's whole
    // write on a copy, at the instants v1 read (`recordedClockCall.test.ts`): v1 is not asked to write the record
    expect(played.writes).toEqual(0);
  },
);

it.each([ROUND_ROBIN, LUCKY_DRAW] as const)('%s preserves assignment writes and notices', (drawType) => {
  const fixture = prepare({ ...singles, drawType, reversed: false });
  const structure = fixture.prepared.events[0].drawDefinitions[0].structures[0];
  const selected = structure.structures?.[0] ?? structure;
  if (drawType === ROUND_ROBIN) expect(selected.positionAssignments.some((assignment) => assignment.bye)).toBe(true);
  for (const assignment of selected.positionAssignments ?? []) {
    assignment.subOrder = 71;
    assignment.marker = 'retained assignment';
  }
  const played = play(fixture, NATIVE);
  expect(played.result.success).toEqual(true);
  expect(played.writes).toEqual(0);
  expect(played.tallyFormats).toHaveLength(drawType === ROUND_ROBIN ? 1 : 0);
});

it('legacy lucky rounds retain assignments and clear stale subOrder through the tally writer', () => {
  const fixture = prepare({ ...singles, drawType: LUCKY_DRAW, drawSize: 6, reversed: false });
  const drawDefinition = fixture.prepared.events[0].drawDefinitions[0];
  drawDefinition.drawType = SINGLE_ELIMINATION;
  const structure = drawDefinition.structures[0];
  expect(isLucky({ drawDefinition, structure })).toEqual(true);
  for (const assignment of structure.positionAssignments) {
    assignment.subOrder = 71;
    assignment.marker = 'retained lucky assignment';
  }
  const played = play(fixture, NATIVE);
  expect(played.result.success).toEqual(true);
  expect(played.tallyFormats).toHaveLength(1);
  const assignments = JSON.parse(played.record).events[0].drawDefinitions[0].structures[0].positionAssignments;
  expect(assignments.map(({ participantId }) => participantId)).toEqual(
    structure.positionAssignments.map(({ participantId }) => participantId),
  );
  expect(assignments.every(({ marker }) => marker === 'retained lucky assignment')).toEqual(true);
  expect(assignments.some(({ subOrder }) => subOrder === undefined)).toEqual(true);
  expect(played.writes).toEqual(0);
});

it('multi-round tally excludes a scored sibling structure from its inputs', () => {
  const fixture = prepare(singles);
  const draw = fixture.prepared.events[0].drawDefinitions[0];
  const structureId = 'scored-sibling';
  const outcome = generateOutcomeFromScoreString({ scoreString: '1-6 1-6', winningSide: 2 }).outcome;
  const matchUps = draw.structures[0].matchUps.map((matchUp) => ({
    ...matchUp,
    ...outcome,
    matchUpId: `sibling-${matchUp.matchUpId}`,
  }));
  const added = tournamentEngine.attachStructures({
    drawId: 'd',
    structures: [{ ...draw.structures[0], structureId, matchUps }],
  });
  expect(added.success, JSON.stringify(added)).toBe(true);
  fixture.prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const sibling = fixture.prepared.events[0].drawDefinitions[0].structures.find((s) => s.structureId === structureId);
  expect(sibling.matchUps).toHaveLength(matchUps.length);
  expect(sibling.matchUps[0].winningSide).toBe(2);
  const played = play(fixture, NATIVE);
  expect(played.result.success).toEqual(true);
  expect(played.tallyFormats).toHaveLength(1);
  expect(played.writes).toEqual(0);
});

it.each([true, false])('tally composes with final scored-time cleanup with deepCopy=%s', (deepCopy) => {
  const fixture = prepare(singles);
  const structure = fixture.prepared.events[0].drawDefinitions[0].structures[0];
  const source = structure.matchUps.find((matchUp) => matchUp.matchUpId === fixture.matchUpId);
  const other = structure.matchUps.find((matchUp) => matchUp.matchUpId !== fixture.matchUpId);
  source.schedule = { scoredTime: '' };
  other.schedule = { scoredTime: '2026-11-07T00:00:00.000Z' };
  other.score = { sets: [], scoreStringSide1: '', scoreStringSide2: '' };
  setDeepCopy(deepCopy, {});
  try {
    const played = play(fixture, NATIVE);
    expect(played.result.success).toEqual(true);
    expect(played.tallyFormats).toHaveLength(1);
    const matches = JSON.parse(played.record).events[0].drawDefinitions[0].structures[0].matchUps;
    // the stale time was the schedule's only attribute, so the schedule goes with it
    expect(matches.find((matchUp) => matchUp.matchUpId === other.matchUpId)).not.toHaveProperty('schedule');
    expect(matches.find((matchUp) => matchUp.matchUpId === source.matchUpId).schedule.scoredTime).toEqual(
      '2026-11-08T00:01:00.000Z',
    );
    expect(played.writes).toEqual(0);
  } finally {
    setDeepCopy(true, {});
  }
});

it('an invalid tally is refused on the copy, and the draw is left as it was', () => {
  const fixture = prepare(singles);
  const structure = fixture.prepared.events[0].drawDefinitions[0].structures[0];
  const other = structure.matchUps.find((matchUp) => matchUp.matchUpId !== fixture.matchUpId);
  other.matchUpId = 3;
  structure.positionAssignments = (structure.positionAssignments ?? []).map((assignment) => ({
    ...assignment,
    marker: 'obsolete assignment annotation',
  }));
  const played = play(fixture, NATIVE, 'draw-only');
  expect(played.result.error.code).toBe('ERR_INVALID_VALUES');
  expect(played.notices).toEqual([]);
  expect(JSON.parse(played.record)).toEqual(JSON.parse(canonicalJson(fixture.prepared)));
  expect(played.writes).toEqual(0);
});

it('multi-round tally reads root policy while the call supplies another policy and format', () => {
  const fixture = prepare(singles);
  fixture.prepared.appliedPolicies.roundRobinTally = { outcomePoints: { win: 11, draw: 5, loss: 2 } };
  const request = {
    policyDefinitions: { roundRobinTally: { outcomePoints: { win: 71, draw: 0, loss: -1 } } },
    matchUpFormat: 'SET1-S:TB10',
  };
  fixture.outcome = generateOutcomeFromScoreString({
    matchUpFormat: request.matchUpFormat,
    scoreString: '10-7',
    winningSide: 1,
  }).outcome;
  const played = play(fixture, NATIVE, 'engine', request);
  expect(played.result.success).toEqual(true);
  expect(played.writes).toEqual(0);
  expect(played.tallyFormats).toEqual([request.matchUpFormat]);
});

it('an ad hoc TEAM line uses its tiebreak-only format inside the dual tally', () => {
  const fixture = prepare({ ...singles, eventType: 'TEAM' });
  const event = fixture.prepared.events[0];
  event.tieFormat.collectionDefinitions[0].matchUpFormat = 'SET1-S:TB10';
  fixture.outcome = generateOutcomeFromScoreString({
    matchUpFormat: 'SET1-S:TB10',
    scoreString: '10-7',
    winningSide: 1,
  }).outcome;
  const played = play(fixture, NATIVE);
  expect(played.result.success).toEqual(true);
  expect(played.writes).toEqual(0);
  expect(played.tallyFormats).toEqual(['SET1-S:T100']);
});

it('an unplayed ad hoc reset keeps the roster and writes every entrant the empty tally', () => {
  const fixture = prepare(singles);
  fixture.outcome = { matchUpStatus: TO_BE_PLAYED };
  const played = play(fixture, NATIVE);
  expect(played.result.success).toEqual(true);
  expect(played.writes).toEqual(0);
});

it('a TEAM tally excludes a stored singles match in the same ad hoc scope', () => {
  const fixture = prepare({ ...singles, eventType: 'TEAM' });
  const structure = fixture.prepared.events[0].drawDefinitions[0].structures[0];
  const dual = structure.matchUps[0];
  structure.matchUps.push({
    ...structuredClone(dual),
    matchUpId: 'stored-singles',
    matchUpType: 'SINGLES',
    tieMatchUps: undefined,
    tieFormat: undefined,
  });
  const played = play(fixture, NATIVE);
  expect(played.result.success).toEqual(true);
  expect(played.writes).toEqual(0);
});

const recipes: Recipe[] = (['SINGLES', 'DOUBLES', 'TEAM'] as const).flatMap((eventType) =>
  [1, 3].flatMap((roundsCount) =>
    (eventType === 'TEAM' ? (['first', 'deciding', 'dual'] as const) : (['first', 'correct', 'clear'] as const)).map(
      (action): Recipe => ({
        eventType,
        roundsCount,
        action,
        drawType: AD_HOC,
        reversed: roundsCount === 3,
      }),
    ),
  ),
);
describe.each([NATIVE, BRIDGE] as const)('uniform tally writer %s', (schema) => {
  it.each(recipes)('$eventType $roundsCount rounds $action', (recipe) => {
    setSchemaWriteMode(schema);
    const fixture = prepare(recipe);
    const played = play(fixture, schema);
    expect(played.result.success, JSON.stringify(played.result)).toEqual(true);
    expect(played.notices.length).toBeGreaterThan(0);
    // A planned result and a result recorded on a copy both leave the live score writer untouched.
    expect(played.writes).toEqual(0);
  });
});
