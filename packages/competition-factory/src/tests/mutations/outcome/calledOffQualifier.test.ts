import { at, drawId, generate, lines, matches, players, standing } from './ruleExamples/standingDraw';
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
import { ABANDONED, CANCELLED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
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
  { eventType: SINGLES, attach: false },
  { eventType: DOUBLES, attach: false },
  { eventType: TEAM, attach: false },
  { eventType: TEAM, attach: true },
];
const qualifyingProfiles = [
  { roundTarget: 1, structureProfiles: [{ stageSequence: 1, drawSize: 2, qualifyingPositions: 1 }] },
];
const won = { winningSide: 1 };
const walk: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED };
const reservation = () =>
  defined(positionAssignmentsOf(draw().structures?.find((s) => s.stage === MAIN))?.find((s) => s.qualifier));
function start({ eventType, attach }: (typeof profiles)[number], place = true, remove = true) {
  setClock('2026-10-25T00:01:00.000Z');
  generate({
    drawSize: 4,
    participantsCount: 3,
    eventType,
    qualifyingProfiles,
    ...(eventType === TEAM && { tieFormat: threeSingles }),
  });
  const progression = { autoPlaceQualifiers: place, autoRemoveQualifiers: remove };
  expect(engine.attachPolicies({ policyDefinitions: { progression } }).success).toBe(true);
  if (attach) attachTeamLineUps(drawId);
  const source = at('Qualifying', 1);
  const receiver = defined(matches().find((m) => m.stage === MAIN && m.sides?.some((s) => s.qualifier)));
  return { source, receiver };
}

function call(matchUpId: string, outcome: MatchUpOutcome, held = false, prepareSides = false) {
  const prepared = structuredClone(storedRecord());
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const entry = playCall({
    prepared,
    params: { drawId, matchUpId, outcome, ...(prepareSides && { enableAutoCalc: true }) },
  });
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  if (held) {
    expect(entry.result.error?.code).toBe(RESULTS_DOWNSTREAM.code);
    expect(entry.notices).toStrictEqual([]);
    expect(storedRecord()).toStrictEqual(prepared);
  } else {
    expect(entry.result.success).toBe(true);
    assertResultNotices({ ...entry, recordBefore: JSON.stringify(prepared) });
  }
  return entry;
}

const callOffs = [ABANDONED, CANCELLED] as const;
const toggles = [false, true];
const modes = toggles.flatMap((place) => toggles.flatMap((remove) => toggles.map((hand) => ({ place, remove, hand }))));
describe.each(profiles)('qualifier and a called-off receiver ($eventType, line-ups $attach)', (profile) => {
  it.each(modes.flatMap((mode) => callOffs.map((matchUpStatus) => ({ ...mode, matchUpStatus }))))(
    '$matchUpStatus follows the open receiver (auto-place $place, auto-remove $remove, by hand $hand)',
    ({ place, remove, hand, matchUpStatus }) => {
      const setup = () => start(profile, place, remove);
      const { source, receiver } = setup();
      const first = defined(players(source)[0]);
      const calledOff = { matchUpStatus };
      call(source.matchUpId, walk);
      expect(reservation().participantId).toBe(place ? first : undefined);
      if (hand)
        expect(
          engine.assignDrawPosition({
            drawId,
            structureId: receiver.structureId,
            drawPosition: reservation().drawPosition,
            participantId: first,
          }).success,
        ).toBe(true);
      const placed = place || hand;
      expect(reservation().participantId).toBe(placed ? first : undefined);
      const before = structuredClone(storedRecord());
      const open = call(source.matchUpId, clear);
      expect(open.result).toStrictEqual({
        success: true,
        connectedStructures: undefined,
        ...(placed && remove && { qualifierRemoved: true }),
      });
      const released = structuredClone(reservation());
      expect(released).not.toHaveProperty('participantId');
      expect(engine.setState(before).success).toBe(true);
      call(receiver.matchUpId, calledOff);
      expect(reservation().participantId).toBe(placed ? first : undefined);
      const { result, notices, arrayStack } = call(source.matchUpId, clear);
      expect.soft(result).toStrictEqual(open.result);
      expect.soft(arrayStack).toStrictEqual(open.arrayStack);
      expect.soft(notices.filter((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toHaveLength(placed ? 1 : 0);
      expect.soft(notices.some((n) => n.startsWith(MODIFY_MATCHUP + ' '))).toBe(true);
      expect.soft(reservation()).toStrictEqual(released);
      expect(stored(receiver.matchUpId)).toMatchObject(calledOff);
      const final = snapshot().record;
      const actual = standing();
      setup();
      // Without automatic placement the source keeps its named players
      // through a clear. Prepare those same sides with no result.
      if (!place && profile.attach) call(source.matchUpId, clear, false, true);
      call(receiver.matchUpId, calledOff);
      expect(actual).toStrictEqual(standing());
      expect(final).toStrictEqual(snapshot().record);
    },
  );
  it('keeps a call-off made before any qualifier arrived', () => {
    const { source, receiver } = start(profile);
    call(receiver.matchUpId, { matchUpStatus: ABANDONED });
    const before = snapshot().record;
    call(source.matchUpId, walk);
    expect(reservation()).not.toHaveProperty('participantId');
    const { result } = call(source.matchUpId, clear);
    expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
    expect(snapshot().record).toStrictEqual(before);
  });
  it.each(['played', 'exit'])('still holds the qualifier for a %s main draw result', (kind) => {
    const { source, receiver } = start(profile);
    call(source.matchUpId, walk);
    if (kind === 'exit') call(receiver.matchUpId, walk);
    else if (profile.eventType === TEAM) {
      for (const m of lines(receiver).slice(0, 2)) call(m.matchUpId, profile.attach ? won : walk);
    } else call(receiver.matchUpId, won);
    expect(stored(receiver.matchUpId).winningSide).toBe(1);
    call(source.matchUpId, clear, true);
  });
});

describe.each(callOffs)('team match called off with %s', (matchUpStatus) => {
  const team = { eventType: TEAM, attach: true };
  it.each([0, 1])('loses the qualifier when deciding line index %i is cleared', (index) => {
    const { source, receiver } = start(team);
    const pair = lines(source).slice(0, 2);
    for (const m of pair) call(m.matchUpId, won);
    expect(reservation().participantId).toBe(players(source)[0]);
    const before = structuredClone(storedRecord());
    const target = defined(pair[index]).matchUpId;
    const open = call(target, clear);
    expect(open.result).toStrictEqual({ success: true, connectedStructures: undefined, qualifierRemoved: true });
    expect(engine.setState(before).success).toBe(true);
    call(receiver.matchUpId, { matchUpStatus });
    const { result, notices } = call(target, clear);
    expect.soft(result).toStrictEqual(open.result);
    expect.soft(notices.filter((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toHaveLength(1);
    expect.soft(reservation()).not.toHaveProperty('participantId');
    const final = snapshot().record;
    const actual = standing();
    start(team);
    call(defined(pair[1 - index]).matchUpId, won);
    call(receiver.matchUpId, { matchUpStatus });
    expect(standing()).toStrictEqual(actual);
    expect(snapshot().record).toStrictEqual(final);
  });
  it.each(['played', 'exit'])('keeps both teams while a %s line stands', (kind) => {
    const { source, receiver } = start(team);
    const [first, second] = lines(source);
    call(defined(first).matchUpId, won);
    call(defined(second).matchUpId, won);
    call(defined(lines(receiver)[0]).matchUpId, kind === 'played' ? won : walk);
    call(receiver.matchUpId, { matchUpStatus });
    call(defined(second).matchUpId, clear, true);
    call(source.matchUpId, clear, true);
  });
});
