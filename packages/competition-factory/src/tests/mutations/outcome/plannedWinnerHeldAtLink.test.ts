import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';

/**
 * A first result on a qualifying structure's last round, where no policy seats the qualifier as the result is entered,
 * is planned as the matchUp's own write (`awaitsPlacement`).
 *
 * Each such call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedWinnerHeldAtLink.json`): the same stored record, the same return and the same ordered notices. The
 * expectation was taken from the same call with the planner withheld, so read off the old writer's run on a copy of
 * the record; that reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The
 * planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/placementClaims', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    awaitsPlacement: (...args: any[]) => !planner.withheld && actual.awaitsPlacement(...args),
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

const drawId = 'held-at-link';
const counts = { planned: 0, placed: 0 };
const saved = savedExpectations('plannedWinnerHeldAtLink');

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
const FLAGS = [undefined, true, false];

const PROFILES: [string, any][] = [
  [
    'one qualifying stage of 8 for 2',
    [{ structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2 }], roundTarget: 1 }],
  ],
  [
    'one qualifying stage of 16 for 4',
    [{ structureProfiles: [{ stageSequence: 1, drawSize: 16, qualifyingPositions: 4 }], roundTarget: 1 }],
  ],
  [
    'two qualifying stages',
    [
      {
        structureProfiles: [
          { stageSequence: 1, drawSize: 16, qualifyingPositions: 4 },
          { stageSequence: 2, drawSize: 8, qualifyingPositions: 2 },
        ],
        roundTarget: 1,
      },
    ],
  ],
];

function generate(qualifyingProfiles: any, policyDefinitions?: any) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ qualifyingProfiles, participantsCount: 28, drawSize: 32, drawId }],
    policyDefinitions,
    nonRandom: 400101,
    setState: true,
  });
}

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the ordered notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

const qualifying = () =>
  (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [])
    .filter((matchUp: any) => matchUp.stage === QUALIFYING)
    .sort(
      (a: any, b: any) =>
        a.stageSequence - b.stageSequence || a.roundNumber - b.roundNumber || a.roundPosition - b.roundPosition,
    );
const ready = (matchUp: any) =>
  matchUp.matchUpStatus === TO_BE_PLAYED && matchUp.sides?.filter((side: any) => side.participantId).length === 2;

describe.each(PROFILES)('%s', (profile, qualifyingProfiles) => {
  it('a first result on a last-round matchUp is planned as the recorded call writes it', () => {
    generate(qualifyingProfiles);
    let guard = 0;
    // play each structure up to its last round, then compare every result on the last round in turn
    while (guard++ < 200) {
      const target = qualifying().find(ready);
      if (!target) break;
      const last = target.finishingRound === 1;
      if (last) {
        const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
        for (const [at, [label, outcome]] of OUTCOMES.entries())
          for (const [flag, propagateExitStatus] of FLAGS.entries())
            for (const winningSide of [1, 2]) {
              const params = {
                outcome: outcome(winningSide),
                matchUpId: target.matchUpId,
                propagateExitStatus,
                drawId,
              };
              const context = `${label} side ${winningSide} propagateExitStatus ${propagateExitStatus}`;
              const saving = `${profile} ready ${guard} outcome ${at} flag ${flag} side ${winningSide}`;
              // the reference run, played only when the expectations are saved: the planner withheld, so a call that
              // is accepted is read off the old writer's run on a copy of the record
              const expected = saved.expectation(saving, () => {
                const read = play(prepared, params, true);
                if (!read.result.error) expect(read.recordings, context).toEqual(1);
                return { observed: observed(read), facts: {} };
              });
              expect(expected, context).toBeDefined();
              const own = play(prepared, params, false);
              expect(saved.differing(expected!, observed(own)), context).toEqual([]);
              if (own.result.error) continue;
              expect(own.recordings, context).toEqual(0);
              counts.planned += 1;
            }
        expect(tournamentEngine.setState(prepared).success).toEqual(true);
      }
      const result = tournamentEngine.setMatchUpStatus({ outcome: scored(1), matchUpId: target.matchUpId, drawId });
      expect(result.success).toEqual(true);
    }
    expect(qualifying().some(ready)).toEqual(false);
  });
});

// CONTROL: where the policy seats the qualifier at once, the placement is the old writer's and the call is recorded
it('a result that seats its qualifier is not planned', () => {
  generate(PROFILES[0][1], { [POLICY_TYPE_PROGRESSION]: { autoPlaceQualifiers: true } });
  let guard = 0;
  while (guard++ < 50) {
    const target = qualifying().find(ready);
    if (!target) break;
    planner.recordings = 0;
    const result: any = tournamentEngine.setMatchUpStatus({ outcome: scored(1), matchUpId: target.matchUpId, drawId });
    expect(result.success).toEqual(true);
    if (target.finishingRound === 1) {
      expect(result.qualifierPlaced).toEqual(true);
      expect(planner.recordings).toEqual(1);
      counts.placed += 1;
    }
  }
  expect(counts.placed).toEqual(2);
});

it('reaches the planned shape', () => {
  saved.close();
  expect(counts.planned).toBeGreaterThan(150);
});
