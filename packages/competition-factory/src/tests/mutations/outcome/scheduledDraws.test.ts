import { attachTeamLineUps, fixtureCalls } from '@Tests/testHarness/outcome/fixtureResult';
import {
  reportOfferedActions,
  takeOfferedResult,
  offeredSchedule,
  directResult,
  leaveOut,
  history,
} from '@Tests/testHarness/offeredActions';
import { SWEEP_DRAW_TYPES, rng } from '@Tests/testHarness/exitPropagation/sweep';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import mocksEngine from '@Assemblies/engines/mock';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, describe, expect, it, vi } from 'vitest';

// constants
import {
  AD_HOC,
  LUCKY_DRAW,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import {
  DEFAULTED,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * Many matchUps have a schedule, and many have none: ladders, ad hoc play, directors who call matches as courts come
 * free. A result means the same for both. Every draw here is played twice with the same calls, once with nothing
 * scheduled and once with half its matchUps scheduled, and must end the same. No result may change what was scheduled.
 *
 * Every result is one its matchUp offers, a team's win is played on its lines, and a schedule is given only where one
 * is offered. The results no action offers are sent in a smaller run of their own, which asks only that each is
 * refused with nothing changed or accepted with the draw still consistent.
 */

const drawId = 'draw';
const venueId = 'venue';
const DRAW_TYPES = [...SWEEP_DRAW_TYPES, ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF, LUCKY_DRAW, AD_HOC];
const EVENT_TYPES = [SINGLES, DOUBLES, TEAM];
const SEEDS = [1, 2, 3, 4];
const STEPS = 14;
// a step proposes again when its proposal is not offered
const PROPOSALS = 4;
reportOfferedActions(import.meta.url);

const collection = { matchUpType: SINGLES, collectionId: 'singles', matchUpCount: 3, matchUpValue: 1 };
const tieFormat = { collectionDefinitions: [collection], winCriteria: { valueGoal: 2 } };

const drawDefinition = (): any => tournamentEngine.getEvent({ drawId }).drawDefinition;
const allMatchUps = (): any[] => tournamentEngine.allDrawMatchUps({ inContext: true, drawId }).matchUps ?? [];
function storedMatchUps(): any[] {
  const members = (structure: any): any[] => [
    ...(matchUpsOf(structure) ?? []),
    ...(structuresOf(structure) ?? []).flatMap(members),
  ];
  const duals = drawDefinition().structures.flatMap(members);
  return duals.flatMap((matchUp: any) => [matchUp, ...(matchUp.tieMatchUps ?? [])]);
}

/** what a director scheduled; the times a result brings with it are its own */
const RESULT_TIMES = new Set(['scoredTime']);
const scheduled = () =>
  Object.fromEntries(
    storedMatchUps().flatMap(({ matchUpId, schedule, timeItems }) => {
      const kept = Object.entries(schedule ?? {}).filter(([key]) => !RESULT_TIMES.has(key));
      const items = (timeItems ?? []).filter(({ itemType }: any) => itemType?.startsWith('SCHEDULE'));
      return kept.length || items.length ? [[matchUpId, JSON.stringify([kept.sort(), items])]] : [];
    }),
  );
/** the draw without its schedules and the stamps of when it changed */
const played = () => {
  const { structures, links } = drawDefinition();
  const left = new Set(['schedule', 'timeItems', 'updatedAt', 'createdAt', 'factory']);
  return JSON.stringify({ structures, links }, (key, value) => (left.has(key) ? undefined : value));
};

function generate({ drawType, eventType, seed }: { drawType: string; eventType: string; seed: number }) {
  const drawProfile: any = { ...(eventType === TEAM && { tieFormat }), drawSize: 8, eventType, drawType, drawId };
  const venueProfiles = [{ venueId, courtsCount: 4, startTime: '08:00', endTime: '20:00' }];
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [drawType === AD_HOC ? { ...drawProfile, automated: true, roundsCount: 2 } : drawProfile],
    nonRandom: seed,
    setState: true,
    venueProfiles,
  });
  expect(result.error).toBeUndefined();
  if (eventType === TEAM) attachTeamLineUps(drawId);
}

function scheduleHalf(seed: number) {
  const random = rng(seed * 31 + 7);
  const { startDate: scheduledDate } = tournamentEngine.getTournament().tournamentRecord;
  const { courts } = tournamentEngine.getVenuesAndCourts();
  let count = 0;
  for (const { matchUpId } of allMatchUps()) {
    if (random() < 0.5) continue;
    const scheduledTime = `${String(9 + Math.floor(random() * 9)).padStart(2, '0')}:00`;
    const { courtId } = courts[Math.floor(random() * courts.length)];
    const place = random() < 0.5 ? { courtId, venueId } : {};
    const time = random() < 0.8 ? { scheduledTime } : {};
    const schedule = { scheduledDate, ...time, ...place };
    // no schedule is offered for a BYE matchUp
    const offered = offeredSchedule({ matchUpId, drawId });
    if (!offered) continue;
    const result = tournamentEngine.addMatchUpScheduleItems({ ...offered.payload, schedule });
    if (result.success) count += 1;
  }
  expect(count).toBeGreaterThan(0);
}

function chooseCall(random: () => number) {
  const matchUps = allMatchUps();
  const decided = matchUps.filter((matchUp) => matchUp.winningSide || matchUp.matchUpStatus?.startsWith('DOUBLE'));
  const open = matchUps.filter(
    ({ winningSide, sides }) => !winningSide && sides?.every((side: any) => side.participantId),
  );
  const again = decided.length > 0 && (random() < 0.3 || !open.length);
  const pool = again ? decided : open;
  if (!pool.length) return undefined;
  const chosen = pool[Math.floor(random() * pool.length)];
  // half the results of a team matchUp come from one of its lines
  const line = chosen.tieMatchUps && random() < 0.5 ? chosen.tieMatchUps[Math.floor(random() * 3)] : undefined;
  const { matchUpId, tieMatchUps } = line ?? chosen;
  const winningSide = 1 + Math.floor(random() * 2);
  const { outcome: scored } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide });
  const won = tieMatchUps ? { winningSide } : scored;
  const outcomes: any[] = [
    won,
    won,
    won,
    { matchUpStatus: WALKOVER, winningSide },
    { matchUpStatus: DEFAULTED, winningSide },
    { matchUpStatus: RETIRED, winningSide },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: INCOMPLETE },
    { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } },
  ];
  const outcome = outcomes[Math.floor(random() * outcomes.length)];
  return { propagateExitStatus: random() < 0.6, matchUpId, outcome, drawId };
}

/** the requests of the next proposal whose first is offered: one, or a team's win line by line */
function chooseOffered(random: () => number): any[] | undefined {
  for (let proposal = 0; proposal < PROPOSALS; proposal += 1) {
    const call = chooseCall(random);
    if (!call) return undefined;
    const requests = teamCalls(call);
    if (!requests) continue;
    const [first, ...rest] = requests;
    const offered = takeOfferedResult(first);
    if (offered) return [offered.params, ...rest];
  }
  return [];
}

/** a team's win as the lines that decide it; none when the lines still to play cannot */
function teamCalls(call: NonNullable<ReturnType<typeof chooseCall>>) {
  try {
    return fixtureCalls(call);
  } catch (error) {
    if (!/cannot decide/.test(String(error))) throw error;
    leaveOut(call, 'the lines still to play cannot decide the team match for that side');
    return undefined;
  }
}

/** every call with what it answered, and the draw it left */
function play(seed: number, calls?: any[]) {
  const random = rng(seed * 7919);
  const answers: any[] = [];
  const sent: any[] = [];
  for (let step = 0; step < (calls?.length ?? STEPS); step += 1) {
    const requests = calls ? [calls[step]] : chooseOffered(random);
    if (!requests) break;
    for (const [index, proposed] of requests.entries()) {
      // a later line of a team's win is asked for when its turn comes
      const request = calls || !index ? proposed : takeOfferedResult(proposed)?.params;
      if (!request) break;
      const before = scheduled();
      const { success, error } = tournamentEngine.setMatchUpStatus(structuredClone(request));
      // A result leaves every schedule as it was, its own matchUp's too.
      expect(scheduled()).toEqual(before);
      answers.push([success ?? false, error?.code, played()]);
      sent.push(request);
      if (error) break;
    }
  }
  return { answers, sent };
}

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Draws left out, each with why no history can be made there. They are reported where the offer is decided, and
 * return here when it changes. Their results are still sent in the direct calls below.
 */
const EXCLUDED: Record<string, string> = {
  [`${TEAM} ${AD_HOC}`]: 'no result is offered on an ad hoc team match scored from its lines, nor on any of its lines',
};
const offeredDraws = (eventType: string) => DRAW_TYPES.filter((drawType) => !EXCLUDED[`${eventType} ${drawType}`]);

describe.each(EVENT_TYPES)('%s', (eventType) => {
  it.each(offeredDraws(eventType))('%s: a draw half scheduled is played as one with nothing scheduled', (drawType) => {
    for (const seed of SEEDS) {
      const recorded = vi.spyOn(recording, 'recordWholeCall');
      generate({ drawType, eventType, seed });
      const bare = play(seed);
      const copies = recorded.mock.calls.length;
      expect(bare.answers.some(([success]) => success)).toEqual(true);

      recorded.mockClear();
      generate({ drawType, eventType, seed });
      scheduleHalf(seed);
      const { answers } = play(seed, bare.sent);
      expect(answers.map(([success, code]) => [success, code])).toEqual(
        bare.answers.map(([success, code]) => [success, code]),
      );
      expect(answers).toEqual(bare.answers);
      // the schedule is no reason for another way of writing the result
      expect(recorded.mock.calls.length).toEqual(copies);
      recorded.mockRestore();
    }
  });
});

// one seed of a few draws, with every result sent as proposed
describe.each(EVENT_TYPES)('%s: direct calls', (eventType) => {
  it.each([SINGLE_ELIMINATION, SWEEP_DRAW_TYPES[2], ROUND_ROBIN, AD_HOC])(
    '%s: refused with nothing changed, or accepted with the draw consistent',
    (drawType) => {
      generate({ drawType, eventType, seed: 1 });
      const log = history(`scheduled direct | ${eventType} | ${drawType}`);
      const random = rng(7919);
      for (let step = 0; step < STEPS; step += 1) {
        const call = chooseCall(random);
        if (!call) break;
        if (log.finding(directResult(call, log))) break;
      }
    },
  );
});

describe('one matchUp', () => {
  const first = () => allMatchUps().find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1);
  const schedule = () => allMatchUps().find((matchUp) => matchUp.matchUpId === first().matchUpId).schedule;
  const startDate = () => tournamentEngine.getTournament().tournamentRecord.startDate;
  const enter = (params: any) => tournamentEngine.setMatchUpStatus({ matchUpId: first().matchUpId, drawId, ...params });
  const won = { outcome: { winningSide: 1 } };

  it('takes a schedule sent with its result, and keeps it through a correction and a clear', () => {
    generate({ drawType: SINGLE_ELIMINATION, eventType: SINGLES, seed: 1 });
    const scheduledDate = startDate();
    const sent = { scheduledTime: '10:00', scheduledDate };
    expect(enter({ ...won, schedule: sent }).success).toEqual(true);
    expect(schedule()).toMatchObject({ scheduledDate });
    expect(schedule().scheduledTime).toContain('10:00');

    for (const outcome of [{ matchUpStatus: WALKOVER, winningSide: 2 }, { matchUpStatus: TO_BE_PLAYED }]) {
      expect(enter({ outcome }).success).toEqual(true);
      expect(schedule()).toMatchObject({ scheduledDate });
      expect(schedule().scheduledTime).toContain('10:00');
    }
  });

  it('can be moved after its result, and the result and the draw stay', () => {
    generate({ drawType: SINGLE_ELIMINATION, eventType: SINGLES, seed: 1 });
    const { matchUpId } = first();
    const scheduledDate = startDate();
    const move = (scheduledTime: string) =>
      tournamentEngine.addMatchUpScheduleItems({ schedule: { scheduledDate, scheduledTime }, matchUpId, drawId });
    expect(move('10:00').success).toEqual(true);
    expect(enter(won).success).toEqual(true);
    const before = played();
    expect(move('15:00').success).toEqual(true);
    expect(schedule().scheduledTime).toContain('15:00');
    expect(played()).toEqual(before);
  });

  it('is cleared of its schedule without losing its result', () => {
    generate({ drawType: SINGLE_ELIMINATION, eventType: SINGLES, seed: 1 });
    scheduleHalf(1);
    const { matchUpId } = first();
    const place = { scheduledDate: startDate(), scheduledTime: '10:00' };
    expect(tournamentEngine.addMatchUpScheduleItems({ schedule: place, matchUpId, drawId }).success).toEqual(true);
    expect(enter(won).success).toEqual(true);
    const before = played();
    const cleared = { scheduledDate: '', scheduledTime: '' };
    expect(tournamentEngine.addMatchUpScheduleItems({ schedule: cleared, matchUpId, drawId }).success).toEqual(true);
    expect(schedule()?.scheduledTime).toBeUndefined();
    expect(played()).toEqual(before);
    expect(first().winningSide).toEqual(1);
  });
});
