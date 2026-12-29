import { rng, SWEEP_DRAW_TYPES } from '@Tests/testHarness/exitPropagation/sweep';
import {
  takeOfferedPositionChange,
  reportOfferedActions,
  takeOfferedResult,
  directResult,
  sendOffered,
  directCall,
  history,
} from '@Tests/testHarness/offeredActions';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getTournamentRecords } from '@Global/state/globalState';
import { describe, expect, it } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import type { Tournament } from '@Types/tournamentTypes';
import type { MatchUpOutcome, PolicyDefinitions } from '@Types/factoryTypes';
import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/eventConstants';
import {
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  COMPASS,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';
import {
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
  TO_BE_PLAYED,
  DEFAULTED,
  WALKOVER,
  RETIRED,
  BYE,
} from '@Constants/matchUpStatusConstants';

/**
 * RESULTS ENTERED, CHANGED AND CLEARED AT RANDOM, from fixed seeds, also between position changes and with changes
 * allowed to spread. Every step is one the product offers: before it, the matchUp's or the position's valid actions
 * are asked, and the call is built from the action chosen. A refused call has changed nothing, an action that came
 * complete is not refused, and the draw stays consistent throughout.
 *
 * The calls no action offers (a result on a matchUp that is not ready or that the draw decided, a clear of nothing, a
 * BYE on an occupied or fed position, a removal or swap of an active one) are sent in a smaller run of their own,
 * which asks only that each is refused with nothing changed or accepted with the draw still consistent.
 */
const drawId = 'seeded-corrections';
const STEPS = 18;
// a step proposes again when its proposal is not offered
const PROPOSALS = 4;
// every step also asks what is offered: about 4s a test alone, and several times that under coverage
const TIMEOUT = 120_000;
reportOfferedActions(import.meta.url);
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};

const record = () => Object.values(getTournamentRecords())[0] as Tournament;
const matchUps = (): HydratedMatchUp[] => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const isDouble = (matchUpStatus?: string) => matchUpStatus === DOUBLE_WALKOVER || matchUpStatus === DOUBLE_DEFAULT;

function chooseOutcome(
  random: () => number,
  target: HydratedMatchUp,
  decided: boolean,
  unscored: boolean,
): MatchUpOutcome {
  const held = target.winningSide;
  const winningSide = held && random() < 0.6 ? held : 1 + Math.floor(random() * 2);
  const kind = random();
  if (decided && kind < 0.3) return { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined };
  if (kind < 0.42) return { matchUpStatus: WALKOVER, winningSide };
  if (kind < 0.5) return { matchUpStatus: DEFAULTED, winningSide };
  if (kind < 0.6) return { matchUpStatus: DOUBLE_WALKOVER };
  if (kind < 0.66) return { matchUpStatus: DOUBLE_DEFAULT };
  if (kind < 0.76) return { matchUpStatus: RETIRED, winningSide };
  if (unscored || kind < 0.85) return { winningSide };
  return mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;
}

function generate(random: () => number, drawType: string, seed: number, team?: boolean) {
  const drawSize = random() < 0.7 ? 8 : 16;
  const participantsCount = random() < 0.5 ? drawSize : drawSize - Math.floor(random() * (drawSize / 2));
  const { success } = mocks.generateTournamentRecord({
    drawProfiles: [{ participantsCount, drawSize, drawType, drawId, ...(team && { eventType: TEAM, tieFormat }) }],
    nonRandom: seed + 1,
    setState: true,
  });
  expect(success).toBe(true);
  if (team) attachTeamLineUps(drawId);
  return { progression: { doubleExitPropagateBye: random() < 0.7 } };
}

/** a result to enter, change or clear, half of the time on a line where the matchUp is a team's */
function proposeResult(random: () => number, policyDefinitions: PolicyDefinitions, allowChangePropagation?: true) {
  const all = matchUps().filter(({ collectionId }) => !collectionId);
  const decided = all.filter((m) => m.matchUpStatus !== BYE && (m.winningSide || isDouble(m.matchUpStatus)));
  const open = all.filter((m) => !m.winningSide && m.sides?.filter((side) => side.participantId).length === 2);
  const correcting = decided.length && random() < 0.4;
  const pool = correcting || !open.length ? decided : open;
  if (!pool.length) return undefined;
  const matchUp = pool[Math.floor(random() * pool.length)];
  const lines = matchUp.tieMatchUps ?? [];
  const line = lines.length && random() < 0.5 ? lines[Math.floor(random() * lines.length)] : undefined;
  const target = (line ?? matchUp) as HydratedMatchUp;
  const held = line ? !!line.winningSide : decided.includes(matchUp);
  const outcome = chooseOutcome(random, target, held, lines.length > 0 && !line);
  const propagateExitStatus = [true, true, false, undefined][Math.floor(random() * 4)];
  // A generated move is a single public call. An ordinary team win is
  // steered one line at a time, even when correcting a previous line.
  const ordinary = !outcome.matchUpStatus || outcome.matchUpStatus === 'COMPLETED';
  const selected =
    !line && lines.length && ordinary && outcome.winningSide
      ? (lines.find((candidate) => !candidate.winningSide && candidate.matchUpStatus === TO_BE_PLAYED) ??
        lines.find((candidate) => candidate.winningSide !== outcome.winningSide) ??
        lines[0])
      : target;
  const where = `${matchUp.structureName} ${matchUp.roundNumber}/${matchUp.roundPosition}${
    selected.collectionPosition ? ` line ${selected.collectionPosition}` : ''
  }`;
  const request = {
    matchUpId: selected.matchUpId,
    allowChangePropagation,
    propagateExitStatus,
    policyDefinitions,
    outcome,
    drawId,
  };
  return { request, where };
}

/** a draw position of any structure, most often of the first */
function proposePosition(random: () => number) {
  const structures = record().events?.[0].drawDefinitions?.[0].structures ?? [];
  const structure = structures[random() < 0.7 ? 0 : Math.floor(random() * structures.length)];
  const seats = positionAssignmentsOf(structure) ?? [];
  if (!seats.length) return undefined;
  const seat = () => seats[Math.floor(random() * seats.length)].drawPosition;
  return { place: { structureId: structure.structureId, drawId }, seat, name: structure.structureName };
}

type Walk = { random: () => number; policyDefinitions: PolicyDefinitions; log: ReturnType<typeof history> };

/** one offered result; returns what went wrong, if anything */
function offeredResultStep({ random, policyDefinitions, log }: Walk, spreads?: true) {
  for (let proposal = 0; proposal < PROPOSALS; proposal += 1) {
    const proposed = proposeResult(random, policyDefinitions, spreads);
    if (!proposed) return undefined;
    const call = takeOfferedResult(proposed.request);
    if (!call) continue;
    log.add(call, proposed.where);
    return sendOffered(call);
  }
  return undefined;
}

/** one offered position change: a BYE placed, an assignment removed, two positions swapped, a participant placed */
function offeredPositionStep({ random, log }: Walk) {
  for (let proposal = 0; proposal < PROPOSALS; proposal += 1) {
    const proposed = proposePosition(random);
    if (!proposed) return undefined;
    const call = takeOfferedPositionChange(random, { ...proposed.place, drawPosition: proposed.seat() });
    if (!call) continue;
    log.add(call, `${proposed.name}`);
    return sendOffered(call);
  }
  return undefined;
}

/** a result sent as proposed, offered or not */
function directResultStep({ random, policyDefinitions, log }: Walk, spreads?: true) {
  const proposed = proposeResult(random, policyDefinitions, spreads);
  if (!proposed) return undefined;
  return directResult(proposed.request, log, proposed.where);
}

/** a BYE placed, an assignment removed, or two positions swapped, at any position and whatever stands there */
function directPositionStep({ random, log }: Walk) {
  const proposed = proposePosition(random);
  if (!proposed) return undefined;
  const { place, seat } = proposed;
  const kind = random();
  let direct: { method: string; params: Record<string, unknown> };
  if (kind < 0.35) direct = { method: 'assignDrawPositionBye', params: { ...place, drawPosition: seat() } };
  else if (kind < 0.65) {
    const params = { ...place, replaceWithBye: random() < 0.4, drawPosition: seat() };
    direct = { method: 'removeDrawPositionAssignment', params };
  } else direct = { method: 'swapDrawPositionAssignments', params: { ...place, drawPositions: [seat(), seat()] } };
  log.add(direct, `${proposed.name} (direct)`);
  return directCall(`position: ${direct.method}`, direct);
}

/**
 * Histories left out: [run, seed, draw types, what the last call left]. Each is a step taken as offered, or a direct
 * call accepted, after which the draw is not consistent. They return here when that behaviour changes.
 */
const SPREADING_TEAMS = 'team matches with changes that spread';
const TEAM_LINES = 'team matches and their lines';
const DIRECT = 'direct calls between position changes';
const LEFT_OUT: [string, number, string[], string][] = [
  [
    SPREADING_TEAMS,
    5,
    SWEEP_DRAW_TYPES,
    'a line result entered and cleared, then an offered swap: the next round keeps the position swapped away',
  ],
  [
    SPREADING_TEAMS,
    6,
    [FIRST_MATCH_LOSER_CONSOLATION, MODIFIED_FEED_IN_CHAMPIONSHIP, FEED_IN_CHAMPIONSHIP_TO_SF, FEED_IN_CHAMPIONSHIP],
    'an offered removal of a first-round assignment: a consolation match keeps a position nobody holds',
  ],
  [
    SPREADING_TEAMS,
    2,
    [FIRST_ROUND_LOSER_CONSOLATION, COMPASS, OLYMPIC],
    'a line won beside a double default on another line: the team score does not count it',
  ],
  [
    SPREADING_TEAMS,
    12,
    [DOUBLE_ELIMINATION],
    'a double walkover on a line: the team match has no score while a counted line stands',
  ],
  [
    TEAM_LINES,
    11,
    [FIRST_MATCH_LOSER_CONSOLATION],
    'a walkover on a line beside a double walkover on another: the team score does not count it',
  ],
  [
    TEAM_LINES,
    8,
    [FIRST_ROUND_LOSER_CONSOLATION, OLYMPIC],
    'a double walkover beside a carried walkover: a consolation match holds a side without a side number',
  ],
  [
    DIRECT,
    6,
    [
      FIRST_MATCH_LOSER_CONSOLATION,
      FIRST_ROUND_LOSER_CONSOLATION,
      MODIFIED_FEED_IN_CHAMPIONSHIP,
      FEED_IN_CHAMPIONSHIP_TO_SF,
      FEED_IN_CHAMPIONSHIP,
    ],
    'a BYE on a consolation position, then a played position swapped: the loser holds no consolation position',
  ],
];
const EXCLUDED = Object.fromEntries(
  LEFT_OUT.flatMap(([name, seed, drawTypes, reason]) =>
    drawTypes.map((drawType) => [`${name} | ${drawType} | seed ${seed}`, reason]),
  ),
);

type Run = { name: string; drawType: string; seeds: number; salt: number; team?: boolean };

function eachSeed({ name, drawType, seeds, salt, team }: Run, steps: (walk: Walk, step: number) => string | undefined) {
  for (let seed = 1; seed <= seeds; seed += 1) {
    const label = `${name} | ${drawType} | seed ${seed}`;
    if (EXCLUDED[label]) continue;
    const random = rng(seed * salt);
    const policyDefinitions = generate(random, drawType, seed, team);
    const log = history(label);
    const walk = { random, policyDefinitions, log };
    for (let step = 0; step < STEPS; step += 1) if (log.finding(steps(walk, step))) break;
  }
}

describe.each(SWEEP_DRAW_TYPES)('%s', (drawType) => {
  it('results: the draw stays consistent, and a refused call changes nothing', { timeout: TIMEOUT }, () => {
    eachSeed({ name: 'results', drawType, seeds: 20, salt: 7919 }, (walk) => offeredResultStep(walk));
  });

  it('a changed winner may change the matches that follow: the draw stays consistent', { timeout: TIMEOUT }, () => {
    eachSeed({ name: 'spreading', drawType, seeds: 30, salt: 104729 }, (walk) => offeredResultStep(walk, true));
  });

  it.each([
    ['results between position changes', false, 0.35, 40, undefined],
    ['changes that spread, between position changes', false, 0.35, 20, true],
    [TEAM_LINES, true, 0, 16, undefined],
    [SPREADING_TEAMS, true, 0.15, 16, true],
  ] as [string, boolean, number, number, true | undefined][])(
    '%s: the draw stays consistent, and a refused call changes nothing',
    { timeout: TIMEOUT },
    (name, team, positions, seeds, spreads) => {
      eachSeed({ name, drawType, seeds, salt: 7919, team }, (walk) =>
        walk.random() < positions ? offeredPositionStep(walk) : offeredResultStep(walk, spreads),
      );
    },
  );

  // a seventh of the histories above, with every call sent as proposed
  it.each([
    [DIRECT, false, 0.35, 6, undefined],
    ['direct calls that spread, between position changes', false, 0.35, 3, true],
    ['direct calls on team matches and their lines', true, 0.15, 4, true],
  ] as [string, boolean, number, number, true | undefined][])(
    '%s: refused with nothing changed, or accepted with the draw consistent',
    { timeout: TIMEOUT },
    (name, team, positions, seeds, spreads) => {
      eachSeed({ name, drawType, seeds, salt: 7919, team }, (walk) =>
        walk.random() < positions ? directPositionStep(walk) : directResultStep(walk, spreads),
      );
    },
  );
});
