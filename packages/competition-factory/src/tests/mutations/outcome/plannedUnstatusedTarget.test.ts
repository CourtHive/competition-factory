import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { storedGraph } from '@Tests/testHarness/outcome/objectGraph';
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
 * Each such call is played twice from one prepared record: planned, and with the planner withheld, so the call is read
 * off the old writer's run on a copy of the record. Both leave the same stored record, the same return and the same
 * ordered notices. The planned call makes no recording.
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
      for (const [label, outcome] of OUTCOMES)
        for (const winningSide of [1, 2]) {
          const params = { outcome: outcome(winningSide), matchUpId: source.matchUpId, drawId };
          const context = `${label} side ${winningSide} round ${source.roundNumber}`;
          const read = play(prepared, params, true);
          const own = play(prepared, params, false);
          expect(own.result, context).toEqual(read.result);
          expect(own.arrayStack, context).toEqual(read.arrayStack);
          expect(own.record === read.record, context).toEqual(true);
          expect(own.notices, context).toStrictEqual(read.notices);
          expect(own.graph, context).toStrictEqual(read.graph);
          if (own.result.error || !read.recordings) continue;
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
  expect(counts.planned).toBeGreaterThan(40);
  expect(counts.statused).toBeGreaterThan(0);
});
