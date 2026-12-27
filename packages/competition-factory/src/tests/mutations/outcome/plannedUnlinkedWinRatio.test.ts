import { sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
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
 * A winner cleared or changed in a structure ranked by win ratio reports whether its previous
 * standings fed a playoff. A standalone structure feeds nothing.
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedUnlinkedWinRatio.json`): the same stored record, the same return and the same ordered notices. The
 * expectation was taken from the same call with the planner withheld, so read off the old writer's run on a copy of
 * the record; that reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The
 * planned call makes no recording.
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
const saved = savedExpectations('plannedUnlinkedWinRatio');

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

// The old writer leaves two empty strings as the score of a walkover that replaced a scored result. The return's graph
// lists them as pairs, and a notice shows the score they leave as an empty object.
const BLANK_SCORES = [
  '["score",[["scoreStringSide1",""],["scoreStringSide2",""]]],',
  '"score":{"scoreStringSide1":"","scoreStringSide2":""},',
  '"score":{},',
];
const withoutBlankScores = (json: string) => BLANK_SCORES.reduce((text, blank) => text.replaceAll(blank, ''), json);

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the ordered notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: {
    graph: JSON.parse(withoutBlankScores(JSON.stringify(run.graph))),
    arrayStack: run.arrayStack,
    result: JSON.parse(withoutBlankScores(JSON.stringify(run.result))),
  },
  record: withoutBlankScores(run.record),
  notices: run.notices.map(withoutBlankScores),
});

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
  const drawn = `${profile.drawType} ${profile.eventType ?? 'SINGLES'}`;
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...profile, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  playable().forEach((matchUp: any, index: number) => {
    const winningSide = 1 + (index % 2);
    const untouched = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    for (const [at, [entered, first]] of FIRST.entries()) {
      expect(tournamentEngine.setState(structuredClone(untouched)).success).toEqual(true);
      const params = { outcome: first(winningSide), matchUpId: matchUp.matchUpId, drawId };
      expect(tournamentEngine.setMatchUpStatus(params).success).toEqual(true);
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [next, [label, then]] of THEN.entries()) {
        const change = { outcome: then(winningSide), matchUpId: matchUp.matchUpId, drawId };
        const context = `${entered}, then ${label}`;
        // the reference run, played only when the expectations are saved: the planner withheld, so the call is read
        // off the old writer's run on a copy of the record
        const expected = saved.expectation(`${drawn} matchUp ${index} first ${at} then ${next}`, () => {
          const read = play(prepared, change, true);
          expect(read.recordings, context).toEqual(1);
          return { observed: observed(read), facts: {} };
        });
        expect(expected, context).toBeDefined();
        const own = play(prepared, change, false);
        expect(saved.differing(expected!, observed(own)), context).toEqual([]);
        expect(own.recordings, context).toEqual(0);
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

it('a round robin that feeds a playoff is planned', () => {
  compare({ drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 8 }, true);
});

it('covers both standalone and linked standings', () => {
  saved.close();
  expect(counts.planned).toEqual(162);
  expect(counts.linked).toEqual(54);
});
