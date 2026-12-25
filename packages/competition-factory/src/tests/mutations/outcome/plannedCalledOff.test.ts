import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { cleared, play, won } from '@Tests/testHarness/outcome/directionFixtures';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { tieFormats } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types
import { ABANDONED, CANCELLED, COMPLETED, IN_PROGRESS, SUSPENDED } from '@Constants/matchUpStatusConstants';
import type { Scenario, Target } from '@Tests/testHarness/outcome/directionFixtures';
import { SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import type { Tournament } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  AD_HOC,
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  LUCKY_DRAW,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * A matchUp called off (ABANDONED, CANCELLED), or completed with no winner (a TEAM line or dual that ends level), sends
 * nobody on: the matchUp is written where it stands (`LOCAL_STATUSES`). So is a drawn result where no winner advances
 * (`entersDrawnResult`).
 *
 * Each scenario is played planned and compared with a saved expectation (`saved/plannedCalledOff.json`): the same
 * stored record and the same return. The expectation was taken from the same scenario played with that plan withheld,
 * so the call was read off the old writer's run on a copy of the record; that reference run is played only when the
 * expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The old writer may stamp an entity it writes and restores, so
 * modification stamps are set aside, and notices are compared by the matchUps they name.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, planned: 0 }));

const CALLED_OFF = new Set<string | undefined>(['ABANDONED', 'CANCELLED', 'COMPLETED']);

vi.mock('@Mutate/matchUps/outcome/plan/directionReasons', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/directionReasons')>();
  const localReason: typeof actual.localReason = (args) => {
    const reason = actual.localReason(args);
    if (reason || !CALLED_OFF.has(args.write?.matchUpStatus)) return reason;
    planner.planned += 1;
    return planner.withheld ? 'route' : undefined;
  };
  return { ...actual, localReason };
});

// counts the calls read off the old writer's run on a copy
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (...args) => {
    const recording = actual.recordWholeCall(...args);
    if (recording) planner.recordings += 1;
    return recording;
  };
  return { ...actual, recordWholeCall };
});

afterEach(() => {
  planner.withheld = false;
  setSubscriptions({ subscriptions: {} });
  setClock();
});

/** the stored record without its modification stamps */
const unstamped = (record: string) => JSON.parse(record, (key, value) => (key === 'updatedAt' ? undefined : value));

/** a TEAM draw with every team's line-up attached, so that its lines can be given results */
const prepared = new Map<string, Tournament>();
function teamDraw({ drawProfile }: Scenario): Tournament | undefined {
  if (drawProfile.eventType !== TEAM) return undefined;
  const drawn = JSON.stringify(drawProfile);
  const held = prepared.get(drawn);
  if (held) return held;
  // the clock is fixed while the draw is made, so the record is the same on every run and can be compared when saved
  setClock('2026-10-25T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...drawProfile, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  const attached = generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
  expect(attached.success).toEqual(true);
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  prepared.set(drawn, record);
  return record;
}

function played(scenario: Scenario, withheld: boolean) {
  const team = teamDraw(scenario);
  Object.assign(planner, { withheld, recordings: 0, planned: 0 });
  const { results, record, notices } = play(scenario, team && { prepared: team });
  planner.withheld = false;
  return {
    notices: new Set<string>(notices.map(keyed)),
    recordings: planner.recordings,
    planned: planner.planned,
    record: unstamped(record),
    results,
  };
}

/** a notice as it is compared: its topic and the matchUp it names */
function keyed(notice: string) {
  const at = notice.indexOf(' ');
  const payload = JSON.parse(notice.slice(at + 1));
  return `${notice.slice(0, at)} ${payload.matchUp?.matchUpId ?? payload.matchUpId ?? ''}`;
}

const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] };

const OFF: [string, Record<string, unknown>][] = [
  ['abandoned', { matchUpStatus: ABANDONED }],
  ['abandoned with its score', { matchUpStatus: ABANDONED, score: partial }],
  ['abandoned with a reason', { matchUpStatus: ABANDONED, matchUpStatusCode: 'OA' }],
  ['cancelled', { matchUpStatus: CANCELLED }],
  ['cancelled over a score', { matchUpStatus: CANCELLED, score: partial }],
];

// what the matchUp held before it was called off
const HELD: [string, Record<string, unknown>[]][] = [
  ['unplayed', []],
  ['in progress', [{ matchUpStatus: IN_PROGRESS, score: partial }]],
  ['suspended', [{ matchUpStatus: SUSPENDED, score: partial }]],
  ['called off before', [{ matchUpStatus: ABANDONED, score: partial }]],
];

// what follows the call: nothing, the matchUp cleared, or the matchUp played after all
const THEN: [string, Record<string, unknown>[]][] = [
  ['', []],
  [', then cleared', [cleared]],
  [', then won', [won(2)]],
];

const DRAWS: [string, number, number][] = [
  [SINGLE_ELIMINATION, 8, 8],
  [SINGLE_ELIMINATION, 8, 7],
  [COMPASS, 8, 8],
  [CURTIS_CONSOLATION, 16, 16],
  [DOUBLE_ELIMINATION, 8, 8],
  [FEED_IN_CHAMPIONSHIP, 8, 7],
  [FIRST_MATCH_LOSER_CONSOLATION, 8, 7],
  [ROUND_ROBIN, 8, 8],
  [LUCKY_DRAW, 10, 10],
  [AD_HOC, 8, 8],
];

const unpositioned = (drawType: string) => drawType === ROUND_ROBIN || drawType === AD_HOC;

const SINGLES: [string, Scenario][] = DRAWS.flatMap(([drawType, drawSize, participantsCount]) => {
  const at: Target = unpositioned(drawType) ? { roundNumber: 1, nth: 1 } : { roundNumber: 1, roundPosition: 2 };
  return HELD.flatMap(([before, entered]) =>
    OFF.flatMap(([off, outcome]) =>
      THEN.map(([after, following]): [string, Scenario] => [
        `${drawType} ${participantsCount}/${drawSize} ${before}, ${off}${after}`,
        {
          drawProfile: {
            drawType,
            drawSize,
            participantsCount,
            ...(drawType === AD_HOC ? { automated: true, roundsCount: 1 } : {}),
          },
          steps: [...entered, outcome, ...following].map((each) => ({ target: at, outcome: each })),
        },
      ]),
    ),
  );
});

// a result level in a format that can end level stands as a draw where no winner advances
const LEVEL = { matchUpStatus: COMPLETED, score: { sets: [{ setNumber: 1, side1Score: 20, side2Score: 20 }] } };
const TIMED_WIN = {
  score: { sets: [{ setNumber: 1, side1Score: 20, side2Score: 21, winningSide: 2 }] },
  matchUpStatus: COMPLETED,
  winningSide: 2,
};
const THEN_TIMED: typeof THEN = [
  ['', []],
  [', then cleared', [cleared]],
  [', then won', [TIMED_WIN]],
];
const DRAWN: [string, Scenario][] = [ROUND_ROBIN, AD_HOC].flatMap((drawType) =>
  HELD.filter(([before]) => before !== 'called off before').flatMap(([before, entered]) =>
    THEN_TIMED.map(([after, following]): [string, Scenario] => [
      `${drawType} ${before}, drawn${after}`,
      {
        drawProfile: {
          ...(drawType === AD_HOC ? { automated: true, roundsCount: 1 } : {}),
          matchUpFormat: 'SET1-S:T20',
          drawSize: 8,
          drawType,
        },
        steps: [...entered, LEVEL, ...following].map((outcome) => ({ target: { roundNumber: 1, nth: 1 }, outcome })),
      },
    ]),
  ),
);

// timed lines, which can end level, and no doubles: a whole dual is played by its singles lines
const INTENNSE = tieFormats.INTENNSE_2026;
const TIMED = INTENNSE.collectionDefinitions.filter(({ matchUpType }) => matchUpType === SINGLES_MATCHUP);
const LINE_FORMATS = TIMED.flatMap(({ matchUpCount, matchUpFormat }) =>
  Array.from({ length: matchUpCount ?? 0 }, () => matchUpFormat ?? ''),
);

/** a line's points: side 1 ahead by `delta`, behind, or level and then with no winner */
const ended = (format: string, delta: number) => {
  const first = { setNumber: 1, side1Score: 20 + Math.max(delta, 0), side2Score: 20 + Math.max(-delta, 0) };
  const sets = format.startsWith('SET2') ? [first, { setNumber: 2, side1Score: 10, side2Score: 10 }] : [first];
  const winningSide = delta ? { winningSide: delta > 0 ? 1 : 2 } : {};
  return { matchUpStatus: COMPLETED, score: { sets }, ...winningSide };
};

const LAST = LINE_FORMATS.length - 1;

// what each line of the dual is won by, in order: the rest of the lines are left to be played
const TIES: [string, number[]][] = [
  ['its first line level', [0]],
  ['a line level after a line won', [1, 0]],
  ['a line won after a line level', [0, -1]],
  ['every line level', LINE_FORMATS.map(() => 0)],
  ['every line played, level in all, the last line level', LINE_FORMATS.map((_, index) => [1, -1][index] ?? 0)],
  ['every line played, decided before a last line level', LINE_FORMATS.map((_, index) => [1][index] ?? 0)],
  ['level in all once its last line is won', LINE_FORMATS.map((_, index) => [1][index] ?? (index === LAST ? -1 : 0))],
];

const TEAMS: [string, Scenario][] = [SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, ROUND_ROBIN].flatMap((drawType) => {
  const dual: Target = drawType === ROUND_ROBIN ? { roundNumber: 1, nth: 0 } : { roundNumber: 1, roundPosition: 1 };
  return [undefined, [{ attribute: 'tieMatchUpsWon' }]].flatMap((tallyDirectives) =>
    TIES.map(([ties, deltas]): [string, Scenario] => [
      `TEAM ${drawType}${tallyDirectives ? ', directives' : ''}: ${ties}`,
      {
        drawProfile: {
          tieFormat: {
            ...INTENNSE,
            winCriteria: { ...INTENNSE.winCriteria, ...(tallyDirectives ? { tallyDirectives } : {}) },
            collectionDefinitions: TIMED,
          },
          eventType: TEAM,
          drawSize: 8,
          drawType,
        },
        steps: deltas.map((delta, singlesLine) => ({
          target: { ...dual, singlesLine },
          outcome: ended(LINE_FORMATS[singlesLine], delta),
        })),
      },
    ]),
  );
});

const counts = { planned: 0, elsewhere: 0 };
const saved = savedExpectations<{ recordings: number }>('plannedCalledOff');

/** a run as it is compared: the returns, the stored record without its stamps, the set of matchUps its notices name */
const observed = (run: ReturnType<typeof played>) => ({
  results: run.results,
  record: JSON.stringify(run.record),
  notices: [...run.notices].sort(),
});

describe('a matchUp called off is planned as the old writer writes it', () => {
  it.each([...SINGLES, ...DRAWN, ...TEAMS])('%s', (label, scenario) => {
    // the reference run, played only when the expectations are saved: the plan withheld, so the call is read off the
    // old writer's run on a copy of the record
    const expected = saved.expectation(label, () => {
      const old = played(scenario, true);
      expect(old.results.every((result: any) => result.success)).toEqual(true);
      return { observed: observed(old), facts: { recordings: old.recordings } };
    });
    expect(expected).toBeDefined();
    const planned = played(scenario, false);

    expect(planned.results.every((result: any) => result.success)).toEqual(true);
    expect(saved.differing(expected!, observed(planned))).toEqual([]);

    // the calls withheld are the ones no longer read off the old writer
    if (planned.planned) expect(expected!.facts.recordings - planned.recordings).toBeGreaterThanOrEqual(1);
    counts[planned.planned ? 'planned' : 'elsewhere'] += 1;
  });

  // a result with no winner leaves no winningSide key, whatever the format
  it.each([
    ['SET1-S:T20', 20],
    ['SET1-S:P32', 16],
  ])('a drawn %s result where nobody had won: no winningSide key', (matchUpFormat, level) => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId: 'd', drawSize: 4, drawType: ROUND_ROBIN, matchUpFormat }],
      nonRandom: 1,
    });
    // held by reference, so the stored matchUp itself is read
    tournamentEngine.setState(tournamentRecord, false);
    const group = (tournamentRecord as any).events[0].drawDefinitions[0].structures[0].structures[0];
    const { matchUpId } = group.matchUps[0];
    const score = { sets: [{ setNumber: 1, side1Score: level, side2Score: level }] };
    const outcome = { matchUpStatus: COMPLETED, score };
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome }).success).toEqual(true);
    expect(group.matchUps[0].matchUpStatus).toEqual(COMPLETED);
    expect('winningSide' in group.matchUps[0]).toEqual(false);
    expect(group.matchUps[0].winningSide).toBeUndefined();
  });

  afterAll(() => {
    saved.close();
    // CONTROL: every scenario reaches the plan
    expect(counts.planned).toBeGreaterThanOrEqual(650);
    expect(counts.elsewhere).toEqual(0);
  });
});
