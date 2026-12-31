import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { captureReturn } from '@Tests/testHarness/outcome/returnParity';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import {
  at,
  byId,
  clear,
  drawId,
  enter,
  generateTeams,
  lines,
  loserGoesTo,
  played,
  players,
  win,
  winnerGoesTo,
  expectSameAsNewDraw,
} from './ruleExamples/standingDraw';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

import {
  DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { DOUBLES } from '@Constants/eventConstants';
import {
  BYE,
  CANCELLED,
  ABANDONED,
  WALKOVER,
  DEFAULTED,
  RETIRED,
  COMPLETED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  vi.useRealTimers();
  engine.reset();
});

const paths = [
  { drawType: SINGLE_ELIMINATION, receive: winnerGoesTo },
  { drawType: FIRST_MATCH_LOSER_CONSOLATION, receive: loserGoesTo },
];
const cases = paths.flatMap((path) =>
  [1, 2].flatMap((first) => [CANCELLED, ABANDONED].map((matchUpStatus) => ({ ...path, first, matchUpStatus }))),
);
it.each(cases)(
  'keeps $matchUpStatus when the second team wins its lines ($drawType, feeder $first first)',
  ({ drawType, receive, first, matchUpStatus }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const second = 3 - first;
    const opening = () => at('Main', 1, first);
    const arriving = () => at('Main', 1, second);
    const decision = { matchUpStatus, matchUpStatusCode: 'OA' };
    const start = () => {
      generateTeams({ drawType });
      win(opening, 1);
      return receive(opening).matchUpId;
    };
    const id = start();
    expect(receive(arriving).matchUpId).toBe(id);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(1);
    expect(enter(byId(id), decision)).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
    expect(stored(id)).toMatchObject(decision);
    const waiting = snapshot().record;
    expectSameAsNewDraw(() => {
      start();
      enter(byId(id), decision);
    });
    expect(snapshot().record).toStrictEqual(waiting);
    const [one, two] = lines(arriving);
    enter(defined(one), played(1));
    expect(stored(id)).toMatchObject(decision);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(1);
    const listener = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
    const answer = enter(defined(two), played(1));
    setSubscriptions({ subscriptions: {} });
    expect(stored(id).matchUpStatus).toBe(matchUpStatus);
    expect(answer).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
    const changes = listener.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
    expect(changes).toContain(id);
    expect(changes).toContain(arriving().matchUpId);
    expect(changes).toContain(defined(two).matchUpId);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(2);
    expect(stored(id)).toMatchObject(decision);
    expect(stored(id)).not.toHaveProperty('winningSide');
    expect(stored(id)).not.toHaveProperty('sideExitProvenance');
    expect(stored(id).score?.sets).toBeUndefined();
    const final = snapshot().record;
    expectSameAsNewDraw(() => {
      start();
      win(arriving, 1);
      enter(byId(id), decision);
    });
    expect(snapshot().record).toStrictEqual(final);
  },
);

const doubles = {
  collectionDefinitions: [
    {
      collectionId: 'doubles',
      collectionName: 'Doubles',
      matchUpType: DOUBLES,
      matchUpCount: 3,
      matchUpValue: 1,
      matchUpFormat: FORMAT_STANDARD,
    },
  ],
  winCriteria: { valueGoal: 2 },
};

function observedArrival(sourceId: string, id: string, send: () => ReturnType<typeof enter>) {
  const changed: string[] = [];
  const notices: string[] = [];
  const recordBefore = JSON.stringify(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall');
  const old = vi.spyOn(writer, 'setMatchUpState');
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (batch) => batch.forEach(({ matchUp }) => changed.push(matchUp.matchUpId)),
      [UPDATE_INCONTEXT_MATCHUP]: (batch) =>
        batch.forEach((item) => notices.push(UPDATE_INCONTEXT_MATCHUP + ' ' + JSON.stringify(item))),
    },
  });
  const result = captureReturn(send());
  setSubscriptions({ subscriptions: {} });
  assertResultNotices({ recordBefore, record: JSON.stringify(storedRecord()), notices });
  expect(changed).toContain(sourceId);
  expect(changed).toContain(id);
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  return result;
}

const teamCases = [1, 2].flatMap((first) =>
  [CANCELLED, ABANDONED].flatMap((matchUpStatus) =>
    [WALKOVER, DEFAULTED, RETIRED, COMPLETED].flatMap((via) =>
      [false, true].map((carry) => ({ first, matchUpStatus, via, carry })),
    ),
  ),
);
it.each(teamCases)(
  'seats the winner of a team $via on a $matchUpStatus receiver (feeder $first first, carry $carry)',
  ({ first, matchUpStatus, via, carry }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const decision = { matchUpStatus, matchUpStatusCode: 'OA' };
    const arriving = () => at('Main', 1, 3 - first);
    const start = () => {
      generateTeams({ drawSize: 4, drawType: SINGLE_ELIMINATION, ...(first === 2 && { tieFormat: doubles }) });
      win(at('Main', 1, first), 1);
      return winnerGoesTo(arriving).matchUpId;
    };
    const send = () =>
      enter(
        arriving,
        { matchUpStatus: via, winningSide: 1 },
        {
          propagateExitStatus: carry,
          ...(via === COMPLETED && { disableAutoCalc: true }),
        },
      );
    const id = start();
    enter(byId(id), decision);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(1);
    const waiting = snapshot().record;
    start();
    enter(byId(id), decision);
    expect(snapshot().record).toStrictEqual(waiting);
    const result = observedArrival(arriving().matchUpId, id, send);
    expect(stored(id)).toMatchObject(decision);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(2);
    const final = snapshot().record;
    expectSameAsNewDraw(() => {
      start();
      expect(captureReturn(send())).toStrictEqual(result);
      enter(byId(id), decision);
    });
    expect(stored(id).sides).toMatchObject([
      { sideNumber: 1, drawPosition: 1, displaySideNumber: 1 },
      { sideNumber: 2, drawPosition: 3, displaySideNumber: 2 },
    ]);
    for (const side of stored(id).sides ?? []) expect(side.lineUp?.length).toBeGreaterThan(0);
    expect(final).toStrictEqual(snapshot().record);
  },
);

// A direct caller has no engine clock for a partial result projection.
it.each([WALKOVER, DEFAULTED, RETIRED, COMPLETED, 'line'] as const)(
  'seats the second team on a direct %s call',
  (via) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const decision = { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' };
    const start = () => {
      generateTeams({ drawSize: 4, drawType: SINGLE_ELIMINATION });
      win(at('Main', 1), 1);
      return at('Main', 2);
    };
    const send = () => {
      const source = at('Main', 1, 2);
      const [first, second] = lines(source);
      if (via === 'line') enter(defined(first), played(1));
      const tournamentRecord = storedRecord();
      const event = defined(tournamentRecord.events?.[0]);
      const drawDefinition = defined(event.drawDefinitions?.[0]);
      return setMatchUpStatus({
        tournamentRecord,
        event,
        drawDefinition,
        matchUpId: via === 'line' ? defined(second).matchUpId : source.matchUpId,
        outcome: via === 'line' ? played(1) : { matchUpStatus: via, winningSide: 1 },
        ...(via === COMPLETED && { disableAutoCalc: true }),
      });
    };
    const receiver = start();
    enter(receiver, decision);
    const rec = vi.spyOn(recording, 'recordWholeCall');
    const old = vi.spyOn(writer, 'setMatchUpState');
    const result = send();
    expect(result.success).toBe(true);
    expect(stored(receiver.matchUpId)).toMatchObject(decision);
    const actual = snapshot().record;
    expectSameAsNewDraw(() => {
      const fresh = start();
      expect(captureReturn(send())).toStrictEqual(captureReturn(result));
      enter(fresh, decision);
    });
    expect(actual).toStrictEqual(snapshot().record);
    expect(rec).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  },
);

const manualScore = (winningSide: number) => ({
  sets: [{ setNumber: 1, winningSide, side1Score: winningSide === 1 ? 2 : 0, side2Score: winningSide === 2 ? 2 : 0 }],
  scoreStringSide1: winningSide === 1 ? '2-0' : '0-2',
  scoreStringSide2: winningSide === 1 ? '0-2' : '2-0',
});
const manualWin = (position: number, winningSide: number) =>
  enter(
    at('Main', 1, position),
    { matchUpStatus: COMPLETED, winningSide, score: manualScore(winningSide) },
    { disableAutoCalc: true },
  );

it.each(
  ['manual', 'lines'].flatMap((prior) =>
    [CANCELLED, ABANDONED].flatMap((matchUpStatus) =>
      [1, 2].map((winningSide) => ({ matchUpStatus, winningSide, prior })),
    ),
  ),
)(
  'keeps $matchUpStatus after a carried correction ($prior) and a manual win for $winningSide',
  ({ matchUpStatus, winningSide, prior }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const callOff = { matchUpStatus, matchUpStatusCode: 'OA' };
    const start = (correct: boolean) => {
      generateTeams({ drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION });
      const first = at('Main', 1);
      const next = winnerGoesTo(first);
      expect(winnerGoesTo(at('Main', 1, 2)).matchUpId).toBe(next.matchUpId);
      // The two played lines stand under the corrected team result.
      if (prior === 'lines') win(first, 2);
      else if (correct) manualWin(1, 2);
      const direct = !correct && prior === 'manual';
      enter(
        first,
        { matchUpStatus: DEFAULTED, winningSide: 1, ...(direct && { score: manualScore(2) }) },
        { propagateExitStatus: true, ...(direct && { disableAutoCalc: true }) },
      );
      return next.matchUpId;
    };
    const id = start(true);
    enter(byId(id), callOff);
    expect(stored(id)).toMatchObject(callOff);
    const waiting = snapshot().record;
    const answer = observedArrival(at('Main', 1, 2).matchUpId, id, () => manualWin(2, winningSide));
    expect(stored(id)).toMatchObject(callOff);
    const seated = snapshot().record;
    expectSameAsNewDraw(() => {
      start(false);
      expect(captureReturn(manualWin(2, winningSide))).toStrictEqual(answer);
      enter(byId(id), callOff);
    });
    expect(seated).toStrictEqual(snapshot().record);
    start(false);
    enter(byId(id), callOff);
    expect(waiting).toStrictEqual(snapshot().record);
  },
);

function namePlayers(id: string, stays: number) {
  const team = defined(byId(id).sides?.find((s) => s.sideNumber === stays)?.participant);
  const chosen = defined(team.individualParticipantIds).slice(0, 3).reverse();
  lines(byId(id)).forEach((line, index) => {
    const existingParticipantId = defined(line.sides?.find((s) => s.sideNumber === stays)?.participantId);
    const assigned = engine.replaceTieMatchUpParticipantId({
      drawId,
      tieMatchUpId: line.matchUpId,
      existingParticipantId,
      newParticipantId: chosen[index],
    });
    expect(assigned.success, JSON.stringify(assigned.error)).toBe(true);
  });
  expect(lines(byId(id)).map((l) => l.sides?.find((s) => s.sideNumber === stays)?.participantId)).toStrictEqual(chosen);
}

// Compare the reopened receiver on its own. Clearing a feeder keeps its
// chosen line-up and manual scoring setting, even without a result.
const departures = ['team', 'lines', 'manual'].flatMap((via) =>
  [1, 2].flatMap((leaves) =>
    [false, true].flatMap((replace) => [false, true].map((named) => ({ via, leaves, replace, named }))),
  ),
);
it.each(departures)(
  'reopens after a $via arrival (feeder $leaves leaves, replace $replace, named $named)',
  ({ via, leaves, replace, named }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const stays = 3 - leaves;
    const start = () => {
      generateTeams({ drawSize: 4, drawType: SINGLE_ELIMINATION });
      return at('Main', 2).matchUpId;
    };
    const send = (position: number, winningSide: number) => {
      const source = at('Main', 1, position);
      if (via === 'lines') return win(source, winningSide);
      if (via === 'manual') return manualWin(position, winningSide);
      return enter(source, { matchUpStatus: WALKOVER, winningSide });
    };
    const id = start();
    send(1, 1);
    enter(byId(id), { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' });
    send(2, 1);
    expect(stored(id).matchUpStatus).toBe(CANCELLED);
    if (named) namePlayers(id, stays);
    const source = at('Main', 1, leaves);
    const target = via === 'lines' && replace ? defined(lines(source)[0]) : source;
    const answer = observedArrival(source.matchUpId, id, () => {
      if (!replace) return enter(source, clear);
      if (via === 'lines') return enter(target, played(2));
      return defined(send(leaves, 2));
    });
    expect(answer.result.success).toBe(true);
    // A split leaves the receiver open for one call. Name the remaining
    // players at that same point on the new draw, before the new arrival.
    const split = via === 'lines' && replace;
    const intermediate = split ? snapshot().entities.get('match ' + id)?.content : undefined;
    if (split) observedArrival(source.matchUpId, id, () => enter(defined(lines(source)[1]), played(2)));
    const receiver = snapshot().entities.get('match ' + id)?.content;
    expect(receiver).toMatchObject({ matchUpStatus: TO_BE_PLAYED });
    expect(receiver).not.toHaveProperty('sideExitProvenance');
    expectSameAsNewDraw(() => {
      start();
      if (split) {
        send(stays, 1);
        const [one, two] = lines(at('Main', 1, leaves));
        enter(defined(one), played(2));
        enter(defined(two), played(1));
        if (named) namePlayers(id, stays);
        expect(intermediate).toStrictEqual(defined(snapshot().entities.get('match ' + id)).content);
        enter(defined(two), played(2));
        return;
      }
      if (leaves !== 1 || replace) send(1, leaves === 1 ? 2 : 1);
      if (leaves !== 2 || replace) send(2, leaves === 2 ? 2 : 1);
      if (named) namePlayers(id, stays);
    });
    expect(receiver).toStrictEqual(defined(snapshot().entities.get('match ' + id)).content);
  },
);

// A win can send a team to one called-off match and a bye to another.
const bothArrivals = [CANCELLED, ABANDONED].flatMap((winnerStatus) =>
  ['lines', 'manual', WALKOVER].map((via) => ({ winnerStatus, via })),
);
it.each(bothArrivals)('keeps $winnerStatus while the other receiver takes a BYE ($via)', ({ winnerStatus, via }) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
  const waitingFinal = { matchUpStatus: winnerStatus, matchUpStatusCode: 'OA' };
  const waitingLoser = { matchUpStatus: winnerStatus === CANCELLED ? ABANDONED : CANCELLED, matchUpStatusCode: 'OA' };
  const carry = { propagateExitStatus: true };
  const start = () => {
    generateTeams({ drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION });
    enter(at('Main', 1), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    enter(at('Main', 1, 3), { matchUpStatus: WALKOVER, winningSide: 2 });
    win(at('Main', 1, 4), 1);
    win(at('Main', 1, 2), 1);
    enter(at('Consolation', 1, 2), { matchUpStatus: RETIRED, winningSide: 1 }, carry);
    win(at('Main', 2), 2);
    return at('Main', 2, 2);
  };
  const source = start();
  const final = winnerGoesTo(source).matchUpId;
  const other = loserGoesTo(source).matchUpId;
  expect(other).toBe(at('Consolation', 2, 2).matchUpId);
  enter(byId(final), waitingFinal);
  enter(byId(other), waitingLoser);
  const [one, two] = lines(source);
  if (via === 'lines') enter(defined(one), played(1));
  expect(stored(final)).toMatchObject(waitingFinal);
  expect(stored(other)).toMatchObject(waitingLoser);
  const send = () => {
    if (via === 'lines') return enter(defined(two), played(1));
    if (via === 'manual')
      return enter(
        source,
        { matchUpStatus: COMPLETED, winningSide: 1, score: manualScore(1) },
        { disableAutoCalc: true },
      );
    return enter(source, { matchUpStatus: WALKOVER, winningSide: 1 });
  };
  const answer = observedArrival(source.matchUpId, final, send);
  expect(stored(source.matchUpId)).toMatchObject({ winningSide: 1 });
  expect(players(byId(final)).filter(Boolean)).toHaveLength(2);
  expect(stored(final)).not.toHaveProperty('winningSide');
  expect(stored(final)).toMatchObject(waitingFinal);
  expect(stored(final)).not.toHaveProperty('sideExitProvenance');
  expect(stored(final).score?.sets).toBeUndefined();
  expect(stored(other).matchUpStatus).toBe(BYE);
  expect(stored(other)).not.toHaveProperty('matchUpStatusCode');
  const arrived = snapshot().record;
  const seated = players(byId(final));
  const otherSeats = players(byId(other));
  // On a new draw keep just the decisions that stand, entering
  // the call-off after the final has both teams.
  start();
  if (via === 'lines') enter(defined(one), played(1));
  expect(captureReturn(send())).toStrictEqual(answer);
  enter(byId(final), waitingFinal);
  expect(stored(final)).toMatchObject(waitingFinal);
  expect(players(byId(final))).toStrictEqual(seated);
  expect(stored(other).matchUpStatus).toBe(BYE);
  expect(players(byId(other))).toStrictEqual(otherSeats);
  expect(snapshot().record).toStrictEqual(arrived);
});

const linkedArrivals = [CANCELLED, ABANDONED].flatMap((matchUpStatus) =>
  ['lines', 'manual', WALKOVER, DEFAULTED, RETIRED].map((via) => ({ matchUpStatus, via })),
);

it.each(linkedArrivals)(
  'seats the winner across a link without reopening $matchUpStatus ($via)',
  ({ matchUpStatus, via }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const decision = { matchUpStatus, matchUpStatusCode: 'OA' };
    const start = () => {
      generateTeams({ drawType: DOUBLE_ELIMINATION, drawSize: 4 });
      win(at('Main', 1, 1), 1);
      win(at('Main', 1, 2), 1);
      win(at('Main', 2), 1);
      win(at('Backdraw', 1), 1);
      return at('Backdraw', 2);
    };
    const source = start();
    const receiver = winnerGoesTo(source);
    expect(receiver.structureId).not.toEqual(source.structureId);
    const id = receiver.matchUpId;
    const send = () => {
      if (via === 'lines') return enter(defined(lines(source)[1]), played(1));
      if (via === 'manual')
        return enter(
          source,
          { matchUpStatus: COMPLETED, winningSide: 1, score: manualScore(1) },
          { disableAutoCalc: true },
        );
      return enter(source, { matchUpStatus: via, winningSide: 1 });
    };
    enter(receiver, decision);
    if (via === 'lines') enter(defined(lines(source)[0]), played(1));
    expect(stored(id)).toMatchObject(decision);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(1);
    const answer = observedArrival(source.matchUpId, id, send);
    expect(stored(id)).toMatchObject(decision);
    expect(stored(id)).not.toHaveProperty('winningSide');
    expect(stored(id)).not.toHaveProperty('sideExitProvenance');
    expect(players(byId(id)).filter(Boolean)).toHaveLength(2);
    const arrived = snapshot().record;
    start();
    if (via === 'lines') enter(defined(lines(source)[0]), played(1));
    expect(captureReturn(send())).toStrictEqual(answer);
    enter(byId(id), decision);
    expect(snapshot().record).toStrictEqual(arrived);
  },
);

const waitingTeams = [CANCELLED, ABANDONED].flatMap((matchUpStatus) =>
  ['manual', 'lines'].flatMap((via) => [false, true].map((named) => ({ matchUpStatus, via, named }))),
);

it.each(waitingTeams)(
  'the BYE replaces $matchUpStatus but keeps the waiting line-up ($via, named $named)',
  ({ matchUpStatus, via, named }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const run = (calledOff: boolean) => {
      generateTeams({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, participantsCount: 6 });
      win(at('Main', 1, 2), 1);
      const source = at('Main', 2);
      const target = loserGoesTo(source);
      const id = target.matchUpId;
      expect(players(target).filter(Boolean)).toHaveLength(1);
      const side = defined(target.sides?.find((s) => s.participantId)?.sideNumber);
      if (named) namePlayers(id, side);
      const waiting = structuredClone(stored(id).sides);
      expect(waiting?.find((s) => s.sideNumber === side)?.lineUp).toHaveLength(3);
      if (calledOff) enter(target, { matchUpStatus, matchUpStatusCode: 'OB' });
      const roster = lines(byId(id)).map((line) => line.sides?.find((s) => s.sideNumber === side)?.participantId);
      const [one, two] = lines(source);
      if (via === 'lines') enter(defined(one), played(1));
      const send = () =>
        via === 'lines'
          ? enter(defined(two), played(1))
          : enter(
              source,
              { matchUpStatus: COMPLETED, winningSide: 1, score: manualScore(1) },
              { disableAutoCalc: true },
            );
      const result = calledOff ? observedArrival(source.matchUpId, id, send) : captureReturn(send());
      const arrived = stored(id);
      expect(arrived.matchUpStatus).toBe(BYE);
      expect(arrived).not.toHaveProperty('matchUpStatusCode');
      expect(arrived.sides).toStrictEqual(waiting);
      expect(
        lines(byId(id)).map((line) => line.sides?.find((s) => s.sideNumber === side)?.participantId),
      ).toStrictEqual(roster);
      return { result, record: snapshot().record };
    };
    const actual = run(true);
    vi.restoreAllMocks();
    expect(actual).toStrictEqual(run(false));
  },
);
