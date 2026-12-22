import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { ADAPTIVE, LUCKY_DRAW } from '@Constants/drawDefinitionConstants';

/**
 * A winner arriving at a next matchUp that was generated with no status (a lucky draw's, an adaptive draw's) is planned
 * as a placement that writes the matchUp to be played (`unstatusedTarget` in `plan/planShared.ts`).
 *
 * Each such call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedUnstatusedTarget.json`): the same stored record, the same return and the same ordered notices. The
 * expectation was taken from the same call with the planner withheld, so read off the old writer's run on a copy of
 * the record; that reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The
 * planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    unstatusedTarget: (...args: any[]) => !planner.withheld && actual.unstatusedTarget(...args),
  };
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

const drawId = 'unstatused-target';
const counts = { planned: 0, statused: 0 };
const saved = savedExpectations<{ recordings?: number }>('plannedUnstatusedTarget');

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${JSON.stringify(payload)}`)),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    record: JSON.stringify(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result,
  };
}

const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const OUTCOMES: [string, (winningSide: number) => any][] = [
  ['a scored result', scored],
  ['a WALKOVER', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a DEFAULTED', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
  [
    'a RETIRED',
    (winningSide) => ({
      ...mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 2-1', matchUpStatus: RETIRED, winningSide })
        .outcome,
    }),
  ],
];

const matchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the ordered notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

const ready = (matchUp: any) =>
  !matchUp.winningSide && matchUp.sides?.filter((side: any) => side.participantId).length === 2;
const stored = (matchUpId?: string) =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.flatMap((structure: any) => structure.matchUps ?? [])
    .find((matchUp: any) => matchUp.matchUpId === matchUpId);

describe.each([
  [LUCKY_DRAW, 11],
  [LUCKY_DRAW, 13],
  [LUCKY_DRAW, 19],
  [ADAPTIVE, 12],
  [ADAPTIVE, 20],
])('%s of %s', (drawType, drawSize) => {
  it('a winner arriving at a matchUp with no status is planned as the recorded call writes it', () => {
    setClock('2026-10-25T00:00:00.000Z');
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawSize, drawId }],
      nonRandom: 400101,
      setState: true,
    });
    let guard = 0;
    while (guard++ < 80) {
      const source = matchUps().find(ready);
      if (!source) break;
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      const target = stored(source.winnerMatchUpId);
      for (const [at, [label, outcome]] of OUTCOMES.entries())
        for (const winningSide of [1, 2]) {
          const params = { outcome: outcome(winningSide), matchUpId: source.matchUpId, drawId };
          const context = `${label} side ${winningSide} round ${source.roundNumber}`;
          const saving = `${drawType} ${drawSize} ready ${guard} outcome ${at} side ${winningSide}`;
          // the reference run, played only when the expectations are saved: the planner withheld, so the call is read
          // off the old writer's run on a copy of the record
          const expected = saved.expectation(saving, () => {
            const read = play(prepared, params, true);
            return { observed: observed(read), facts: read.recordings ? { recordings: read.recordings } : {} };
          });
          expect(expected, context).toBeDefined();
          const own = play(prepared, params, false);
          expect(saved.differing(expected!, observed(own)), context).toEqual([]);
          if (own.result.error || !expected!.facts.recordings) continue;
          // the only calls the withheld planner turns into recordings are arrivals at a matchUp with no status
          expect(target && target.matchUpStatus === undefined, context).toEqual(true);
          expect(own.recordings, context).toEqual(0);
          counts.planned += 1;
        }
      if (target && target.matchUpStatus !== undefined) counts.statused += 1;
      expect(tournamentEngine.setState(prepared).success).toEqual(true);
      const result = tournamentEngine.setMatchUpStatus({ outcome: scored(1), matchUpId: source.matchUpId, drawId });
      expect(result.success).toEqual(true);
    }
  });
});

it('reaches the planned shape, and passes matchUps that already hold a status', () => {
  saved.close();
  expect(counts.planned).toBeGreaterThan(40);
  expect(counts.statused).toBeGreaterThan(0);
});
