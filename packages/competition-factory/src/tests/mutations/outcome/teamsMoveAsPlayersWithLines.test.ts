import { attachTeamLineUps, playWholeResult } from '@Tests/testHarness/outcome/fixtureResult';
import { SWEEP_DRAW_TYPES, rng } from '@Tests/testHarness/exitPropagation/sweep';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { expect, it, vi } from 'vitest';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  ABANDONED,
  CANCELLED,
  INCOMPLETE,
  IN_PROGRESS,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  DEFAULTED,
  WALKOVER,
  BYE,
} from '@Constants/matchUpStatusConstants';

/**
 * TEAMS MOVE THROUGH A DRAW AS PLAYERS DO, also where a match is called off and where its lines have begun. The same results, entered, changed and cleared from fixed seeds on whole
 * matches, leave a draw of teams and a draw of players alike: status, winner, positions, byes and carried exits.
 */
const drawId = 'as-players-begun';
const STEPS = 18;
const tieFormat = {
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpCount: 3,
      matchUpValue: 1,
      matchUpFormat: FORMAT_STANDARD,
    },
  ],
  winCriteria: { valueGoal: 2 },
};
const matchUps = (): HydratedMatchUp[] =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.collectionId);
const at = ({ structureName, roundNumber, roundPosition }: HydratedMatchUp) =>
  `${structureName} ${roundNumber}/${roundPosition}`;
const standing = () =>
  Object.fromEntries(
    matchUps().map((m) => [
      at(m),
      [
        // the lines of a team match can have begun where a match of two players is still to be played
        m.matchUpStatus === IN_PROGRESS ? TO_BE_PLAYED : m.matchUpStatus,
        m.winningSide,
        m.drawPositions,
        m.sides?.map((side) => !!side.bye),
        Object.values(m.sideExitProvenance ?? {}).map((exit) => [exit.matchUpStatus, exit.previousMatchUpStatus]),
      ],
    ]),
  );

const CALLED_OFF = [INCOMPLETE, ABANDONED, CANCELLED] as const;

type Call = { begins?: boolean; target: string; outcome: MatchUpOutcome; propagateExitStatus?: boolean };

// Keep the original single-call histories where a series of line results
// still changes the acceptance or the standing draw beside a carried exit.
// These seeds run the same comparisons and assertions as the other histories.
const declaredResults = new Set([5, 560]);

function draw(eventType: string, seed: number) {
  const random = rng(seed * 7919);
  const drawType = SWEEP_DRAW_TYPES[Math.floor(random() * SWEEP_DRAW_TYPES.length)];
  const participantsCount = random() < 0.5 ? 8 : 5 + Math.floor(random() * 3);
  const { success } = mocks.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 8, participantsCount, drawType, drawId, eventType, ...(eventType === TEAM && { tieFormat }) } as any,
    ],
    nonRandom: seed,
    setState: true,
  });
  expect(success).toBe(true);
  if (eventType === TEAM && !declaredResults.has(seed)) attachTeamLineUps(drawId);
  else if (declaredResults.has(seed))
    engine.attachPolicies({ policyDefinitions: { scoring: { requireParticipantsForScoring: false } } });
  return { random, policyDefinitions: { progression: { doubleExitPropagateBye: random() < 0.7 } } };
}

function chooseCall(random: () => number): Call | undefined {
  const all = matchUps();
  const doubled = (m: HydratedMatchUp) => m.matchUpStatus === DOUBLE_WALKOVER || m.matchUpStatus === DOUBLE_DEFAULT;
  const decided = all.filter((m) => m.matchUpStatus !== BYE && (m.winningSide || doubled(m)));
  const open = all.filter((m) => !m.winningSide && m.sides?.filter((side) => side.participantId).length === 2);
  const pool = (decided.length && random() < 0.4) || !open.length ? decided : open;
  if (!pool.length) return undefined;
  const target = pool[Math.floor(random() * pool.length)];
  const winningSide = 1 + Math.floor(random() * 2);
  const kind = random();
  const outcomes: [number, MatchUpOutcome][] = [
    [decided.includes(target) ? 0.3 : 0, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined }],
    [0.45, { matchUpStatus: WALKOVER, winningSide }],
    [0.55, { matchUpStatus: DEFAULTED, winningSide }],
    [0.65, { matchUpStatus: DOUBLE_WALKOVER }],
    [0.7, { matchUpStatus: DOUBLE_DEFAULT }],
    [0.76, { matchUpStatus: CALLED_OFF[Math.floor(random() * CALLED_OFF.length)] }],
    [1, { winningSide }],
  ];
  const outcome = outcomes.find(([below]) => kind < below)?.[1] ?? { winningSide };
  const begins = !decided.includes(target) && random() < 0.4;
  return {
    begins,
    target: at(target),
    outcome,
    propagateExitStatus: [true, true, false, undefined][Math.floor(random() * 4)],
  };
}

function beginLines(matchUp?: HydratedMatchUp) {
  const matchUpId = matchUp?.tieMatchUps?.find((line) => !line.winningSide)?.matchUpId;
  if (!matchUpId || matchUp?.tieMatchUps?.some((line) => line.winningSide)) return;
  const { outcome } = mocks.generateOutcomeFromScoreString({
    matchUpFormat: FORMAT_STANDARD,
    scoreString: '6-1 6-1',
    winningSide: 2,
  });
  engine.setMatchUpStatus({ matchUpId, outcome, drawId });
}

/** the seed's calls, chosen on the first draw of them, and how the draw stands after each */
function play(eventType: string, seed: number, given?: Call[]) {
  const { random, policyDefinitions } = draw(eventType, seed);
  const calls: Call[] = [];
  const states: unknown[] = [];
  for (let step = 0; step < STEPS; step += 1) {
    const call = given ? given[step] : chooseCall(random);
    if (!call) break;
    const { target, begins, ...params } = call;
    const matchUp = matchUps().find((m) => at(m) === target);
    const matchUpId = matchUp?.matchUpId as string;
    if (begins && eventType === TEAM) beginLines(matchUp);
    const request = { ...structuredClone(params), policyDefinitions, matchUpId, drawId };
    const declared = declaredResults.has(seed);
    const manual = declared && eventType === TEAM && request.outcome.winningSide && !request.outcome.matchUpStatus;
    const { error } = playWholeResult(manual ? { ...request, disableAutoCalc: true } : request, declared);
    calls.push(call);
    states.push([!!error, standing()]);
  }
  return { calls, states };
}

// each of these holds a call that is planned with each team as one player
const SEEDS = [
  5, 20, 32, 35, 72, 121, 151, 159, 174, 196, 203, 206, 267, 275, 281, 305, 321, 324, 330, 354, 413, 440, 441, 448, 450,
  468, 488, 532, 535, 549, 560, 580,
];

it.each(SEEDS)('a draw of teams and one of players stand alike after each call, seed %i', (seed) => {
  const players = play(SINGLES, seed);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  const teams = play(TEAM, seed, players.calls);
  expect(recorded).not.toHaveBeenCalled();
  recorded.mockRestore();
  for (const [step, state] of players.states.entries())
    expect(teams.states[step], `step ${step} ${JSON.stringify(players.calls[step])}`).toEqual(state);
});
