import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { isDoubleExit } from '@Validators/isExit';
import { setClock } from '@Tools/clock';
import { draw, drawId, frozenInstant, snapshot, stored } from './clearRecord';

// constants and types
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import {
  BYE,
  CANCELLED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import type { DrawTypeUnion, MatchUp } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function start(
  eventType: typeof SINGLES | typeof DOUBLES,
  drawType: DrawTypeUnion,
  participantsCount: number,
  nonRandom = 1,
) {
  setClock(frozenInstant);
  const drawProfiles = [{ drawId, drawType, drawSize: 8, eventType, participantsCount }];
  expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom, setState: true }).success).toBe(true);
  const clean = structuredClone(storedRecord());
  const restart = () => expect(engine.setState(structuredClone(clean)).success).toBe(true);
  const main = draw().structures![0];
  const find = (round: number, position: number) =>
    matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
  const play = (match: MatchUp, outcome: MatchUpOutcome, propagateExitStatus = true) => {
    const { stack, ...answer } = engine.setMatchUpStatus({
      drawId,
      matchUpId: match.matchUpId,
      outcome: structuredClone(outcome),
      propagateExitStatus,
    });
    expect(answer.success, JSON.stringify(answer)).toBe(true);
    return answer;
  };
  return { find, play, restart };
}

/** the record without the reasons on what a double exit produced, which sent nobody on */
function withoutProducedReasons(record: ReturnType<typeof snapshot>['record']) {
  const copy = structuredClone(record);
  for (const structure of copy.events?.[0].drawDefinitions?.[0].structures ?? [])
    for (const m of matchUpsOf(structure) ?? [])
      if (Object.values(m.sideExitProvenance ?? {}).some((exit) => isDoubleExit(exit.previousMatchUpStatus)))
        delete m.sideStatusCodes;
  return copy;
}

function watch() {
  const changes = new Set<string>();
  let announced = false;
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_DRAW_DEFINITION]: () => {
        announced = true;
      },
      [MODIFY_POSITION_ASSIGNMENTS]: (batch: { structureId: string }[]) =>
        batch.forEach(({ structureId }) => changes.add(structureId)),
      [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
        batch.forEach(({ matchUp }) => changes.add(matchUp.matchUpId)),
    },
  });
  const record = vi.spyOn(recording, 'recordWholeCall');
  return (...ids: string[]) => {
    expect(record).not.toHaveBeenCalled();
    expect(announced).toBe(true);
    for (const id of ids) expect(changes.has(id), id).toBe(true);
  };
}

const walk: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } };
const both: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } };
const brackets = [
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  DOUBLE_ELIMINATION,
  COMPASS,
] as const;
for (const eventType of [SINGLES, DOUBLES] as const) {
  it.each(brackets)(`${eventType} carries both reasons when a walkover replaces a double default in %s`, (drawType) => {
    const { find, play, restart } = start(eventType, drawType, 8);
    const left = find(1, 3),
      right = find(1, 4);
    play(left, walk);
    const first = snapshot().record;
    const answer = play(right, walk);
    const standing = snapshot().record;
    const meeting = right.loserMatchUpId!;
    expect(stored(meeting).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(stored(meeting).sideStatusCodes).toStrictEqual({ 1: 'W1', 2: 'W1' });
    restart();
    play(left, walk);
    expect(snapshot().record).toStrictEqual(first);
    play(right, both);
    expect(stored(right.matchUpId).sideStatusCodes).toStrictEqual(both.sideStatusCodes);
    const delivered = watch();
    expect(play(right, walk)).toStrictEqual(answer);
    delivered(right.matchUpId, meeting);
    // the player who waited beyond the BYE left their reason with the exit that stands there now
    expect(withoutProducedReasons(snapshot().record)).toStrictEqual(withoutProducedReasons(standing));
  });

  it(`${eventType} carries the reason past a BYE after a double default in the other semifinal`, () => {
    const { find, play, restart } = start(eventType, DOUBLE_ELIMINATION, 4);
    const left = find(2, 1),
      right = find(2, 2);
    play(right, walk);
    play(left, both);
    const landing = find(4, 1).matchUpId;
    expect(stored(landing).sideStatusCodes).toStrictEqual({ 1: 'W1' });
    for (const structure of draw().structures!) {
      for (const m of matchUpsOf(structure) ?? []) {
        if (m.matchUpStatus === BYE) expect(m).not.toHaveProperty('sideStatusCodes');
      }
    }
    const standing = snapshot().record;
    restart();
    play(left, both);
    const delivered = watch();
    expect(play(right, walk)).toStrictEqual({ success: true, context: {} });
    delivered(right.matchUpId);
    expect(snapshot().record).toStrictEqual(standing);
  });

  it(`${eventType} records the winning feeder again when the restored winner passes two defaults`, () => {
    const { find, play, restart } = start(eventType, FIRST_ROUND_LOSER_CONSOLATION, 7, 1737);
    const left = find(2, 1),
      right = find(2, 2),
      last = find(3, 1),
      source = find(1, 4);
    const setup = () => {
      play(find(1, 2), {
        matchUpStatus: RETIRED,
        winningSide: 2,
        sideStatusCodes: { 1: 'RJ' },
        score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 6, winningSide: 2 }] },
      });
      play(find(1, 3), both);
    };
    const replacement: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } };
    setup();
    play(left, both);
    const answer = play(source, replacement);
    const standing = snapshot().record;
    const receipts = () =>
      Object.values(stored(last.matchUpId).sideExitProvenance ?? {})
        .map((r) => r.sourceMatchUpId)
        .sort();
    expect(receipts()).toStrictEqual([left.matchUpId, right.matchUpId].sort());
    restart();
    setup();
    play(source, both);
    play(left, both);
    const delivered = watch();
    expect(play(source, replacement)).toStrictEqual(answer);
    delivered(source.matchUpId, right.matchUpId, last.matchUpId);
    expect(receipts()).toStrictEqual([left.matchUpId, right.matchUpId].sort());
    expect(snapshot().record).toStrictEqual(standing);
  });

  it(`${eventType} restores the waiting player's reason when the opposite BYE is withdrawn`, () => {
    const { find, play, restart } = start(eventType, COMPASS, 4, 784);
    const left = find(2, 1),
      right = find(2, 2),
      meeting = left.loserMatchUpId!;
    const opponent: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } };
    play(left, walk);
    const waiting = structuredClone(stored(meeting));
    const answer = play(right, opponent);
    const standing = snapshot().record;
    expect(stored(meeting).sideStatusCodes).toStrictEqual({ 1: 'W1', 2: 'DM' });
    restart();
    play(right, both);
    play(left, walk);
    expect(stored(meeting).matchUpStatus).toBe(BYE);
    play(right, { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' });
    expect(stored(meeting).sideExitProvenance).toStrictEqual(waiting.sideExitProvenance);
    expect(stored(meeting).sideStatusCodes).toStrictEqual(waiting.sideStatusCodes);
    const delivered = watch();
    expect(play(right, opponent)).toStrictEqual(answer);
    delivered(right.matchUpId, meeting);
    expect(snapshot().record).toStrictEqual(standing);
  });

  it.each([false, true])(`${eventType} sends an exit past an unfinished result (points played %s)`, (played) => {
    const { find, play, restart } = start(eventType, FEED_IN_CHAMPIONSHIP_TO_SF, 4, 73);
    const left = find(2, 1),
      right = find(2, 2);
    const incoming: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } };
    play(left, walk);
    const answer = play(right, incoming);
    const standing = snapshot();
    restart();
    if (played)
      play(right, {
        matchUpStatus: RETIRED,
        winningSide: 2,
        score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 6, winningSide: 2 }] },
      });
    play(right, { matchUpStatus: INCOMPLETE, matchUpStatusCode: 'OA' });
    expect(stored(right.matchUpId).matchUpStatusCode).toBe('OA');
    if (played) expect(stored(right.matchUpId).score?.scoreStringSide1).toBe('2-6');
    play(left, walk);
    const delivered = watch();
    expect(play(right, incoming)).toStrictEqual(answer);
    delivered(right.matchUpId);
    expect(stored(right.matchUpId)).not.toHaveProperty('matchUpStatusCode');
    expect(snapshot().record).toStrictEqual(standing.record);
  });

  it.each([
    { n: 4, seed: 6460, seat: 2 },
    { n: 7, seed: 984, seat: 1 },
  ])(`${eventType} places the arriving loser over a hand-placed BYE at $seat`, ({ n, seed, seat }) => {
    const { find, play, restart } = start(eventType, FIRST_MATCH_LOSER_CONSOLATION, n, seed);
    const match = find(2, seat);
    const target = () =>
      draw().structures!.find((s) => matchUpsOf(s)?.some((m) => m.matchUpId === match.loserMatchUpId))!;
    const before = () => {
      if (n === 7) play(find(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    };
    const enter = () => play(match, { matchUpStatus: WALKOVER, winningSide: 3 - seat }, false);
    before();
    const answer = enter();
    const standing = snapshot().record;
    const assignment = () => positionAssignmentsOf(target())!.find((p) => p.drawPosition === seat)!;
    expect(assignment().participantId).toBeTruthy();
    restart();
    expect(
      engine.assignDrawPositionBye({ drawId, structureId: target().structureId, drawPosition: seat }).success,
    ).toBe(true);
    before();
    expect(assignment().bye).toBe(true);
    const delivered = watch();
    expect(enter()).toStrictEqual(answer);
    expect(assignment()).not.toHaveProperty('bye');
    delivered(match.matchUpId, target().structureId);
    if (n === 7) delivered(match.loserMatchUpId!);
    expect(snapshot().record).toStrictEqual(standing);
  });
}
