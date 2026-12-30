import { attachTeamLineUps, playWholeResult } from '@Tests/testHarness/outcome/fixtureResult';
import { SWEEP_DRAW_TYPES, rng } from '@Tests/testHarness/exitPropagation/sweep';
import { directResult, history, reportOfferedActions, takeOfferedResult } from '@Tests/testHarness/offeredActions';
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
 * TEAMS MOVE THROUGH A DRAW AS PLAYERS DO, also where a match is called off and where its lines have begun. The same
 * results, entered, changed and cleared from fixed seeds on whole matches, leave a draw of teams and a draw of players
 * alike: status, winner, positions, byes and carried exits. Each result is one the players' matchUp offers, and a
 * team's ordinary win is played on its lines.
 */
const drawId = 'as-players-begun';
const STEPS = 18;
// a step proposes again when its proposal is not offered
const PROPOSALS = 4;
reportOfferedActions(import.meta.url);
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

// Histories that named the team's winner on the team match itself, with no line-ups. No form offers that while the
// match is scored from its lines, so they are sent directly and held only to a clean refusal or a consistent draw.
const namedDirectly = [5, 121, 174, 203, 281, 305, 324, 330, 354, 440, 549, 560];

// Keep the original single-call histories where a series of line results
// still changes the acceptance or the standing draw beside a carried exit.
// These seeds run the same comparisons and assertions as the other histories. Their calls are sent as first
// chosen, offered or not, with no line-ups, and a team's plain win is entered by hand as a manual result.
const declaredResults = new Set([5, 560]);

function draw(eventType: string, seed: number, declared = false) {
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
  if (eventType === TEAM && !declared) attachTeamLineUps(drawId);
  else if (declared)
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

/** the next call the players' matchUp offers, with the outcome its action gave */
function chooseOffered(random: () => number, policyDefinitions: object): Call | undefined {
  for (let proposal = 0; proposal < PROPOSALS; proposal += 1) {
    const call = chooseCall(random);
    if (!call) return undefined;
    const matchUpId = matchUps().find((m) => at(m) === call.target)?.matchUpId as string;
    const { propagateExitStatus, outcome } = call;
    const offered = takeOfferedResult({ propagateExitStatus, policyDefinitions, matchUpId, outcome, drawId });
    if (offered) return { ...call, outcome: offered.params.outcome };
  }
  return undefined;
}

function beginLines(matchUp?: HydratedMatchUp, direct = false) {
  const matchUpId = matchUp?.tieMatchUps?.find((line) => !line.winningSide)?.matchUpId;
  if (!matchUpId || matchUp?.tieMatchUps?.some((line) => line.winningSide)) return;
  const { outcome } = mocks.generateOutcomeFromScoreString({
    matchUpFormat: FORMAT_STANDARD,
    scoreString: '6-1 6-1',
    winningSide: 2,
  });
  if (direct) return void engine.setMatchUpStatus({ matchUpId, outcome, drawId });
  const offered = takeOfferedResult({ matchUpId, outcome, drawId });
  if (offered) engine.setMatchUpStatus(offered.params);
}

/** the seed's calls, chosen on the first draw of them, and how the draw stands after each */
function play(eventType: string, seed: number, given?: Call[], declared = false) {
  const { random, policyDefinitions } = draw(eventType, seed, declared);
  const calls: Call[] = [];
  const states: unknown[] = [];
  for (let step = 0; step < STEPS; step += 1) {
    const chosen = () => (declared ? chooseCall(random) : chooseOffered(random, policyDefinitions));
    const call = given ? given[step] : chosen();
    if (!call) break;
    const { target, begins, ...params } = call;
    const matchUp = matchUps().find((m) => at(m) === target);
    const matchUpId = matchUp?.matchUpId as string;
    if (begins && eventType === TEAM) beginLines(matchUp, declared);
    const request = { ...structuredClone(params), policyDefinitions, matchUpId, drawId };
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

/**
 * Histories left out, each with how the two draws came to differ. They are reported where the draw's behaviour is
 * decided, and return here when it changes.
 */
const EXCLUDED: Record<number, string> = {
  5: 'a final won on its lines and then cancelled: the semifinal winner can be changed for players and not for teams',
};

it.each(SEEDS.filter((seed) => !EXCLUDED[seed]))(
  'a draw of teams and one of players stand alike after each call, seed %i',
  (seed) => {
    const players = play(SINGLES, seed);
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    const teams = play(TEAM, seed, players.calls);
    expect(recorded).not.toHaveBeenCalled();
    recorded.mockRestore();
    for (const [step, state] of players.states.entries())
      expect(teams.states[step], `step ${step} ${JSON.stringify(players.calls[step])}`).toEqual(state);
  },
);

it.each([...declaredResults])(
  'a draw of teams with results entered by hand and one of players stand alike after each call, seed %i',
  (seed) => {
    const players = play(SINGLES, seed, undefined, true);
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    const teams = play(TEAM, seed, players.calls, true);
    expect(recorded).not.toHaveBeenCalled();
    recorded.mockRestore();
    for (const [step, state] of players.states.entries())
      expect(teams.states[step], `step ${step} ${JSON.stringify(players.calls[step])}`).toEqual(state);
  },
);

it.each(namedDirectly)(
  'a team result named on the match itself is refused with nothing changed or leaves a consistent draw, seed %i',
  (seed) => {
    const { random, policyDefinitions } = draw(TEAM, seed, true);
    const log = history(`declared team results | seed ${seed}`);
    for (let step = 0; step < STEPS; step += 1) {
      const call = chooseCall(random);
      if (!call) break;
      const { target, begins: _begins, ...params } = call;
      const matchUpId = matchUps().find((m) => at(m) === target)?.matchUpId as string;
      if (log.finding(directResult({ ...params, policyDefinitions, matchUpId, drawId }, log, target))) break;
    }
  },
);
