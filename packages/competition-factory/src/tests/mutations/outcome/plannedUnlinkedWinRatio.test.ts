import { sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { AD_HOC, ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLES_EVENT } from '@Constants/eventConstants';

/**
 * A winner cleared or changed in a structure ranked by win ratio is planned where the draw has no links, so the
 * structure's standings feed nothing and the result carries no connected-structures flag (`feedsOnStandings`).
 *
 * Each call is played twice from one prepared record: planned, and with the planner withheld, so the call is read off
 * the old writer's run on a copy of the record. Both leave the same stored record, the same return and the same
 * ordered notices. The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    feedsOnStandings: (view: any) => (planner.withheld ? !!view.draw.winRatio : actual.feedsOnStandings(view)),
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

const drawId = 'unlinked-win-ratio';
const counts = { planned: 0, linked: 0 };

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${sortedJson(payload)}`)),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    // stored key order is not compared
    record: sortedJson(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result,
  };
}

const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const FIRST: [string, (winningSide: number) => any][] = [
  ['a scored result', scored],
  ['a WALKOVER', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a DEFAULTED', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
];
const THEN: [string, (winningSide: number) => any][] = [
  ['cleared', () => ({ matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: undefined })],
  ['the other winner, scored', (winningSide) => scored(3 - winningSide)],
  ['the other winner by WALKOVER', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide: 3 - winningSide })],
];

const playable = () =>
  (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [])
    .filter((matchUp: any) => matchUp.sides?.filter((side: any) => side.participantId).length === 2)
    .slice(0, 6);

function compare(profile: any, linked: boolean) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...profile, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  playable().forEach((matchUp: any, index: number) => {
    const winningSide = 1 + (index % 2);
    const untouched = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    for (const [entered, first] of FIRST) {
      expect(tournamentEngine.setState(structuredClone(untouched)).success).toEqual(true);
      const params = { outcome: first(winningSide), matchUpId: matchUp.matchUpId, drawId };
      expect(tournamentEngine.setMatchUpStatus(params).success).toEqual(true);
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [label, then] of THEN) {
        const change = { outcome: then(winningSide), matchUpId: matchUp.matchUpId, drawId };
        const context = `${entered}, then ${label}`;
        const read = play(prepared, change, true);
        const own = play(prepared, change, false);
        expect(own.result, context).toEqual(read.result);
        expect(own.arrayStack, context).toEqual(read.arrayStack);
        expect(own.record === read.record, context).toEqual(true);
        expect(own.notices, context).toStrictEqual(read.notices);
        expect(own.graph, context).toStrictEqual(read.graph);
        expect(read.recordings, context).toEqual(1);
        expect(own.recordings, context).toEqual(linked ? 1 : 0);
        if (linked) counts.linked += 1;
        else counts.planned += 1;
      }
    }
    expect(tournamentEngine.setState(untouched).success).toEqual(true);
    expect(
      tournamentEngine.setMatchUpStatus({ outcome: scored(1), matchUpId: matchUp.matchUpId, drawId }).success,
    ).toEqual(true);
  });
}

describe.each([
  ['an ad hoc draw', { drawType: AD_HOC, drawSize: 8, automated: true, roundsCount: 2 }],
  ['a round robin', { drawType: ROUND_ROBIN, drawSize: 8 }],
  ['a doubles round robin', { drawType: ROUND_ROBIN, drawSize: 8, eventType: DOUBLES_EVENT }],
])('%s', (_, profile) => {
  it('a winner cleared or changed is planned as the recorded call writes it', () => compare(profile, false));
});

// CONTROL: a round robin with a playoff has links, and its calls are still read off the old writer's run
it('a round robin that feeds a playoff is not planned', () => {
  compare({ drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 8 }, true);
});

it('reaches the planned shape and the control', () => {
  expect(counts.planned).toEqual(162);
  expect(counts.linked).toEqual(54);
});
