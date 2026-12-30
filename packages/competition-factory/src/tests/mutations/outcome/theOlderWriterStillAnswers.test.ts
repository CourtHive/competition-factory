import { directResult, history, reportOfferedActions, takeOfferedResult } from '@Tests/testHarness/offeredActions';
import type { ResultRequest } from '@Tests/testHarness/offeredActions';
import { SWEEP_DRAW_TYPES, rng } from '@Tests/testHarness/exitPropagation/sweep';
import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import mocks from '@Assemblies/engines/mock';
import { expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { FEED_IN_CHAMPIONSHIP, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  ABANDONED,
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * A call the planner has no plan for is still written by the older writer. Few calls reach it on their own, so it is
 * asked here for every call of some random draws, from the state the planner left, and most of its answers must agree.
 * Every call is one the matchUp's valid actions offer; the calls no action offers are sent in a smaller run of their
 * own, which asks only that each is refused with nothing changed or accepted with the draw still consistent.
 */
const drawId = 'older-writer';
const STEPS = 16;
// a step proposes again when its proposal is not offered
const PROPOSALS = 4;
// every step also asks what is offered: about 4s a test alone, and several times that under coverage
const TIMEOUT = 120_000;
reportOfferedActions(import.meta.url);
const matchUps = (): HydratedMatchUp[] =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.collectionId);
const standing = () =>
  matchUps().map(({ matchUpId, matchUpStatus, winningSide, sides }) => [
    matchUpId,
    matchUpStatus,
    winningSide,
    sides?.map((side) => [side.participantId, !!side.bye]),
  ]);

function chooseCall(random: () => number) {
  const all = matchUps().filter((m) => m.matchUpStatus !== BYE);
  const decided = all.filter((m) => m.winningSide || [DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(`${m.matchUpStatus}`));
  const open = all.filter((m) => m.readyToScore && !decided.includes(m));
  const pool = (decided.length && random() < 0.45) || !open.length ? decided : open;
  if (!pool.length) return undefined;
  const { matchUpId } = pool[Math.floor(random() * pool.length)];
  const winningSide = 1 + Math.floor(random() * 2);
  const outcomes: MatchUpOutcome[] = [
    { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined },
    { matchUpStatus: WALKOVER, winningSide },
    { matchUpStatus: DEFAULTED, winningSide },
    { matchUpStatus: RETIRED, winningSide },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: DOUBLE_DEFAULT },
    { matchUpStatus: ABANDONED },
    { winningSide },
    { winningSide },
  ];
  const outcome = outcomes[Math.floor(random() * outcomes.length)];
  return { matchUpId, outcome, propagateExitStatus: random() < 0.7, drawId };
}

/** the next call a matchUp offers, built from its action */
function chooseOffered(propose: () => ResultRequest | undefined) {
  for (let proposal = 0; proposal < PROPOSALS; proposal += 1) {
    const call = propose();
    if (!call) return undefined;
    const offered = takeOfferedResult(call);
    if (offered) return offered.params;
  }
  return undefined;
}

function generate(drawType: string, seed: number, random: () => number) {
  const drawSize = seed % 3 ? 8 : 16;
  const participantsCount = seed % 2 ? drawSize : drawSize - 1 - Math.floor(random() * (drawSize / 2 - 1));
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize, participantsCount, drawType, drawId }],
    nonRandom: seed,
    setState: true,
  });
  return { progression: { doubleExitPropagateBye: random() < 0.6 } };
}

it.each(SWEEP_DRAW_TYPES)(
  '%s: the older writer takes every call, mostly as it is planned',
  { timeout: TIMEOUT },
  (drawType) => {
    const total = { asked: 0, agreed: 0 };
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = rng(seed * 104_729);
      const policyDefinitions = generate(drawType, seed, random);
      for (let step = 0; step < STEPS; step += 1) {
        const call = chooseOffered(() => chooseCall(random));
        if (!call) break;
        // every third call may change who won beneath later results
        const params = { ...call, policyDefinitions, ...(step % 3 === 2 && { allowChangePropagation: true }) };
        const before = structuredClone(engine.getState());
        const planned = engine.setMatchUpStatus(structuredClone(params));
        const left = structuredClone(engine.getState());
        const plan = standing();

        engine.setState(before.tournamentRecords);
        const planner = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
        const older = engine.setMatchUpStatus(structuredClone(params));
        planner.mockRestore();
        // it answers: a result, or an error that names its reason
        expect(older.success ?? !!older.error?.code).toBe(true);
        total.asked += 1;
        if (!!older.success === !!planned.success && JSON.stringify(standing()) === JSON.stringify(plan))
          total.agreed += 1;
        engine.setState(left.tournamentRecords);
      }
    }
    expect(total.agreed / total.asked).toBeGreaterThan(0.75);
  },
);

// a quarter of the histories above, with every call sent as proposed
it.each(SWEEP_DRAW_TYPES)(
  '%s: direct calls are refused with nothing changed, or leave a consistent draw',
  (drawType) => {
    for (let seed = 1; seed <= 5; seed += 1) {
      const random = rng(seed * 104_729);
      const policyDefinitions = generate(drawType, seed, random);
      const log = history(`older writer direct | ${drawType} | seed ${seed}`);
      for (let step = 0; step < STEPS; step += 1) {
        const call = chooseCall(random);
        if (!call) break;
        const params = { ...call, policyDefinitions, ...(step % 3 === 2 && { allowChangePropagation: true }) };
        if (log.finding(directResult(params, log))) break;
      }
    }
  },
);

const LINE_OUTCOMES: ((winningSide: number) => MatchUpOutcome)[] = [
  () => ({ matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined }),
  (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide }),
  (winningSide) => ({ matchUpStatus: WALKOVER, winningSide }),
  () => ({ matchUpStatus: DOUBLE_DEFAULT }),
  (winningSide) => ({ winningSide }),
  (winningSide) => ({ winningSide }),
];

it.each([SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, ROUND_ROBIN])(
  '%s: the older writer takes the lines of team matches',
  (drawType) => {
    const collection = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
    const tieFormat = {
      collectionDefinitions: [{ ...collection, collectionId: 'singles', matchUpFormat: FORMAT_STANDARD }],
      winCriteria: { valueGoal: 2 },
    };
    let agreed = 0;
    let asked = 0;
    for (const seed of [1, 2, 3]) {
      const random = rng(seed * 7919);
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4, drawType, drawId, eventType: TEAM, tieFormat } as any],
        nonRandom: seed,
        setState: true,
      });
      const scoring = {
        processCodes: { incompleteAssignmentsOnDefault: ['RANKING.IGNORE'] },
        requireParticipantsForScoring: false,
      };
      engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: scoring } });
      // a line is offered a result once both of its players are named
      attachTeamLineUps(drawId);
      for (let step = 0; step < 24; step += 1) {
        const params = chooseOffered(() => {
          const duals = matchUps().filter((m) => m.sides?.every((side) => side.participantId));
          const lines = duals[Math.floor(random() * duals.length)].tieMatchUps ?? [];
          const { matchUpId } = lines[Math.floor(random() * lines.length)];
          const outcome = LINE_OUTCOMES[Math.floor(random() * LINE_OUTCOMES.length)](1 + Math.floor(random() * 2));
          return { matchUpId, outcome, drawId };
        });
        if (!params) break;
        const { tournamentRecords } = structuredClone(engine.getState());
        const planned = engine.setMatchUpStatus(structuredClone(params));
        const left = structuredClone(engine.getState());
        const plan = JSON.stringify(standing());

        engine.setState(tournamentRecords);
        const planner = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
        const older = engine.setMatchUpStatus(structuredClone(params));
        planner.mockRestore();
        expect(older.success ?? !!older.error?.code).toBe(true);
        asked += 1;
        if (!!older.success === !!planned.success && JSON.stringify(standing()) === plan) agreed += 1;
        engine.setState(left.tournamentRecords);
      }
    }
    expect(agreed / asked).toBeGreaterThan(0.75);
  },
);
