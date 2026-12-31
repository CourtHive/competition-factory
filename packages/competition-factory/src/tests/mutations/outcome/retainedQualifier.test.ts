import { at, drawId, generate, standing } from './ruleExamples/standingDraw';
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
import { ABANDONED, CANCELLED, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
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
function prepare({ eventType, manual, attach }: (typeof profiles)[number]) {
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
      policyDefinitions: { progression: { autoPlaceQualifiers: true, autoRemoveQualifiers: true } },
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
    const expected = snapshot().record;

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
    expect(snapshot().record).toStrictEqual(expected);
  });
});
