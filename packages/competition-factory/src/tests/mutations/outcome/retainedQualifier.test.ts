import { at, drawId, enter as submit, generate, lines, played, standing } from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { draw, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  IN_PROGRESS,
  NOT_PLAYED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { MAIN } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const profiles = [
  { eventType: SINGLES, manual: false, attach: false },
  { eventType: DOUBLES, manual: false, attach: false },
  { eventType: TEAM, manual: false, attach: false },
  { eventType: TEAM, manual: true, attach: false },
  { eventType: TEAM, manual: false, attach: true },
];
const qualifyingProfiles = [
  { roundTarget: 1, structureProfiles: [{ stageSequence: 1, drawSize: 4, qualifyingPositions: 2 }] },
];
function prepare({ eventType, manual, attach }: (typeof profiles)[number], autoPlaceQualifiers = true) {
  const tieFormat = manual ? { ...threeSingles, winCriteria: { aggregateValue: true } } : threeSingles;
  generate({
    eventType,
    drawSize: 4,
    participantsCount: 2,
    qualifyingProfiles,
    ...(eventType === TEAM && { tieFormat }),
  });
  expect(
    engine.attachPolicies({
      policyDefinitions: { progression: { autoPlaceQualifiers, autoRemoveQualifiers: true } },
    }).success,
  ).toBe(true);
  if (attach) attachTeamLineUps(drawId);
  const source = at('Qualifying', 1);
  if (manual) expect(engine.disableTieAutoCalc({ drawId, matchUpId: source.matchUpId }).success).toBe(true);
  return source;
}

const reservations = () =>
  defined(positionAssignmentsOf(draw().structures?.find((s) => s.stage === MAIN))).filter((s) => s.qualifier);
function enter(matchUpId: string, outcome: MatchUpOutcome, ensureLineUps = false) {
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({
    prepared,
    params: { drawId, matchUpId, outcome, ...(ensureLineUps && { enableAutoCalc: true }) },
  });
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  return call;
}

describe.each(profiles)('retained qualifier $eventType manual $manual line-ups $attach', (profile) => {
  it.each([TO_BE_PLAYED, ABANDONED, CANCELLED] as const)('releases the first winner on %s', (matchUpStatus) => {
    const source = prepare(profile);
    const { matchUpId } = source;
    const first = defined(source.sides?.[0].participantId);
    const start = structuredClone(storedRecord());
    const outcome = { matchUpStatus };
    // A clear keeps the players already named on the qualifier.
    enter(matchUpId, outcome, profile.attach && matchUpStatus === TO_BE_PLAYED);
    const fresh = standing();
    const expected = snapshot();
    const cancelled = matchUpStatus === CANCELLED;
    if (cancelled) {
      // A fresh cancellation makes a blank score. Releasing the retained
      // qualifier removes that key. Compare everything else as stored.
      const final = defined(expected.entities.get('match ' + matchUpId)).content;
      expect(final).toHaveProperty('score', { scoreStringSide1: '', scoreStringSide2: '' });
      if ('score' in final) delete final.score;
    }

    expect(engine.setState(start).success).toBe(true);
    const placed = enter(matchUpId, profile.manual ? { winningSide: 1 } : { matchUpStatus: WALKOVER, winningSide: 1 });
    expect(placed.result).toStrictEqual({ success: true, context: {}, qualifierPlaced: true });
    const seats = structuredClone(reservations());
    expect(seats.map((s) => s.participantId).filter(Boolean)).toStrictEqual([first]);
    const changed = enter(matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
    expect(changed.result).toStrictEqual({ success: true, context: {} });
    expect(stored(matchUpId)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 2 });
    expect(reservations()).toStrictEqual(seats);
    const { result, notices } = enter(matchUpId, outcome);
    expect(result).toStrictEqual(
      matchUpStatus === TO_BE_PLAYED
        ? { success: true, connectedStructures: undefined, qualifierRemoved: undefined }
        : { success: true },
    );
    expect(notices.filter((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toHaveLength(1);
    expect(notices.filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))).toHaveLength(2);
    expect(reservations().every((s) => !Object.hasOwn(s, 'participantId'))).toBe(true);
    expect(stored(matchUpId)).not.toHaveProperty('sideExitProvenance');
    expect(standing()).toStrictEqual(fresh);
    if (cancelled) expect(stored(matchUpId)).not.toHaveProperty('score');
    expect(snapshot().record).toStrictEqual(expected.record);
  });
});

const teamWithLines = { eventType: TEAM, manual: false, attach: true };
function scoredFinal(side: number, walkover = false) {
  const source = prepare(teamWithLines);
  const first = defined(lines(source)[0]);
  const second = defined(lines(source)[1]);
  if (walkover) submit(source, { matchUpStatus: WALKOVER, winningSide: 3 - side });
  submit(first, played(side));
  submit(second, played(side));
  return { source, first, second };
}

it('keeps both played points when the qualifying dual is abandoned after a default', () => {
  const { source, first, second } = scoredFinal(1);
  const { matchUpId } = source;
  const assigned = structuredClone(reservations());
  submit(source, { matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(reservations()).toStrictEqual(assigned);
  expect(stored(matchUpId)).toMatchObject({ winningSide: 2, matchUpStatus: DEFAULTED });
  const outcome = { matchUpStatus: ABANDONED } as const;
  const answer = enter(matchUpId, outcome);
  expect(answer.result).toStrictEqual({ success: true });
  expect(stored(matchUpId)).toMatchObject({ ...outcome, score: { scoreStringSide1: '2-0' } });
  for (const id of [first.matchUpId, second.matchUpId]) expect(stored(id).winningSide).toBe(1);
  expect(stored(matchUpId)).not.toHaveProperty('winningSide');
  expect(stored(matchUpId)).not.toHaveProperty('sideExitProvenance');
  expect(reservations().every((seat) => !Object.hasOwn(seat, 'participantId'))).toBe(true);
  const actual = standing();
  const score = structuredClone(stored(matchUpId).score);
  const fresh = scoredFinal(1);
  submit(fresh.source, outcome);
  expect(actual).toStrictEqual(standing());
  expect(score).toStrictEqual(stored(matchUpId).score);
});

it.each([false, true])('corrects a line after the other finalist kept the place (other final played %s)', (other) => {
  const { source, first, second } = scoredFinal(2, true);
  const clear = { matchUpStatus: TO_BE_PLAYED } as const;
  submit(source, clear);
  expect(stored(source.matchUpId)).toMatchObject({ winningSide: 2, matchUpStatus: COMPLETED });
  expect(reservations().some((s) => s.participantId === source.sides?.[0].participantId)).toBe(true);
  if (other) {
    const final = at('Qualifying', 1, 2);
    submit(final, { matchUpStatus: WALKOVER, winningSide: 1 });
    submit(final, clear);
  }
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId: first.matchUpId, outcome: played(1) } });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.result).toStrictEqual({ success: true });
  expect(call.notices).toHaveLength(8);
  expect([first, second].map((line) => stored(line.matchUpId).orderOfFinish)).toStrictEqual([2, 1]);
  const actual = standing();
  const fresh = prepare(teamWithLines);
  submit(defined(lines(fresh)[1]), played(2));
  submit(defined(lines(fresh)[0]), played(1));
  expect(actual).toStrictEqual(standing());
});

it('keeps the played points on cancellation when releasing the retained team', () => {
  const { source } = scoredFinal(1);
  const score = structuredClone(stored(source.matchUpId).score);
  submit(source, { matchUpStatus: DEFAULTED, winningSide: 2 });
  const reply = enter(source.matchUpId, { matchUpStatus: CANCELLED });
  expect(reply.result).toStrictEqual({ success: true });
  expect(stored(source.matchUpId)).toMatchObject({ matchUpStatus: CANCELLED, score });
  expect(reservations().every((s) => !Object.hasOwn(s, 'participantId'))).toBe(true);
});

it('keeps the dual in progress for the next line when the retained team leaves', () => {
  const { source, first } = scoredFinal(1);
  submit(source, { matchUpStatus: DEFAULTED, winningSide: 2 });
  const reply = enter(source.matchUpId, { matchUpStatus: NOT_PLAYED });
  expect(reply.result).toStrictEqual({ success: true });
  expect(stored(source.matchUpId)).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '2-0' } });
  expect(reservations().every((s) => !Object.hasOwn(s, 'participantId'))).toBe(true);
  enter(first.matchUpId, played(2));
  expect(stored(source.matchUpId)).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-1' } });
});

it('drops the inherited format when clearing the final after hand placement of its loser', () => {
  const source = prepare(teamWithLines, false);
  const { matchUpId } = source;
  for (const line of lines(source).slice(0, 2)) submit(line, played(1));
  expect(stored(matchUpId)).toHaveProperty('tieFormat');
  const { drawPosition } = defined(reservations()[0]);
  const participantId = defined(source.sides?.[1].participantId);
  const structureId = defined(at('Main', 1).structureId);
  expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
  expect(reservations().map((s) => s.participantId)).toContain(participantId);
  const reply = enter(matchUpId, { matchUpStatus: TO_BE_PLAYED });
  expect(reply.result).toStrictEqual({ success: true, connectedStructures: undefined, qualifierRemoved: undefined });
  expect(stored(matchUpId)).not.toHaveProperty('tieFormat');
  expect(reservations().every((s) => !Object.hasOwn(s, 'participantId'))).toBe(true);
  const actual = standing();
  prepare(teamWithLines);
  expect(actual).toStrictEqual(standing());
});
