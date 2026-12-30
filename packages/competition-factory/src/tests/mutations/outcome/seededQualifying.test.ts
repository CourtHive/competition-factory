import { rng } from '@Tests/testHarness/exitPropagation/sweep';
import {
  reportOfferedActions,
  takeOfferedResult,
  directResult,
  sendOffered,
  history,
} from '@Tests/testHarness/offeredActions';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import type { MatchUpOutcome, PolicyDefinitions } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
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
 * QUALIFYING RESULTS ENTERED, CHANGED AND CLEARED AT RANDOM, from fixed seeds, together with those of the main draw.
 * Every step is one the matchUp's valid actions offer, built from the action. A refused call has changed nothing, and
 * results alone always leave a consistent draw. The results no action offers are sent in a smaller run of their own,
 * which asks only that each is refused with nothing changed or accepted with the draw still consistent.
 */
const drawId = 'seeded-qualifying';
const STEPS = 18;
// a step proposes again when its proposal is not offered
const PROPOSALS = 4;
// every step also asks what is offered: about 4s a test alone, and several times that under coverage
const TIMEOUT = 120_000;
reportOfferedActions(import.meta.url);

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

function generate(random: () => number, seed: number, automatic: boolean) {
  const participantsCount = random() < 0.5 ? 6 : 5;
  const qualifyingProfiles = [
    { structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2, participantsCount: 7 }] },
  ];
  const { success } = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, qualifyingProfiles, participantsCount, drawId } as any],
    nonRandom: seed + 1,
    setState: true,
  });
  expect(success).toBe(true);
  return {
    progression: {
      doubleExitPropagateBye: random() < 0.7,
      autoRemoveQualifiers: automatic,
      autoPlaceQualifiers: automatic,
    },
  };
}

/** a result to enter, change or clear */
function proposeResult(random: () => number, policyDefinitions: PolicyDefinitions) {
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
  const where = `${matchUp.structureName} ${matchUp.roundNumber}/${matchUp.roundPosition}`;
  return { request: { matchUpId: target.matchUpId, propagateExitStatus, policyDefinitions, outcome, drawId }, where };
}

type Walk = { random: () => number; policyDefinitions: PolicyDefinitions; log: ReturnType<typeof history> };

/** one offered result; returns what went wrong, if anything */
function offeredStep({ random, policyDefinitions, log }: Walk) {
  for (let proposal = 0; proposal < PROPOSALS; proposal += 1) {
    const proposed = proposeResult(random, policyDefinitions);
    if (!proposed) return undefined;
    const call = takeOfferedResult(proposed.request);
    if (!call) continue;
    log.add(call, proposed.where);
    return sendOffered(call);
  }
  return undefined;
}

/** a result sent as proposed, offered or not */
function directStep({ random, policyDefinitions, log }: Walk) {
  const proposed = proposeResult(random, policyDefinitions);
  if (!proposed) return undefined;
  return directResult(proposed.request, log, proposed.where);
}

/**
 * Histories left out, each with what its last call did. They are reported where the draw's behaviour is decided,
 * and return here when it changes.
 */
const EXCLUDED: Record<string, string> = {};

describe.each([true, false])('qualifiers placed and removed automatically: %s', (automatic) => {
  const reserved = () =>
    matchUps().filter((m) => m.stage === 'MAIN' && m.sides?.some((side) => side.qualifier && side.participantId));

  it('the draw stays consistent, and a refused call changes nothing', { timeout: TIMEOUT }, () => {
    let placed = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const label = `qualifying ${automatic} | seed ${seed}`;
      if (EXCLUDED[label]) continue;
      const random = rng(seed * 7919);
      const policyDefinitions = generate(random, seed, automatic);
      const log = history(label);
      for (let step = 0; step < STEPS; step += 1) {
        if (log.finding(offeredStep({ random, policyDefinitions, log }))) break;
        placed += reserved().length;
      }
    }
    expect(placed > 0).toBe(automatic);
  });

  // a sixth of the histories above, with every result sent as proposed
  it('direct calls: refused with nothing changed, or accepted with the draw consistent', { timeout: TIMEOUT }, () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const label = `qualifying ${automatic} direct | seed ${seed}`;
      if (EXCLUDED[label]) continue;
      const random = rng(seed * 7919);
      const policyDefinitions = generate(random, seed, automatic);
      const log = history(label);
      for (let step = 0; step < STEPS; step += 1)
        if (log.finding(directStep({ random, policyDefinitions, log }))) break;
    }
  });
});

describe('a qualifying final', () => {
  const final = () =>
    defined(matchUps().find((m) => m.structureName === 'Qualifying' && m.roundNumber === 2 && m.roundPosition === 1));
  const places = (participantId?: string) =>
    matchUps().filter((m) => m.stage === 'MAIN' && m.sides?.some((side) => side.participantId === participantId))
      .length;
  const { score } = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
  const outcomes: MatchUpOutcome[] = [
    { winningSide: 1, score },
    { matchUpStatus: WALKOVER, winningSide: 1 },
    { matchUpStatus: DEFAULTED, winningSide: 1 },
    { matchUpStatus: RETIRED, winningSide: 1 },
  ];

  it.each(outcomes)('its winner takes one place in the main draw, also entered again: %o', (outcome) => {
    const policyDefinitions = generate(rng(1), 1, true);
    const enter = (matchUpId: string, result: MatchUpOutcome) =>
      expect(engine.setMatchUpStatus({ policyDefinitions, outcome: result, matchUpId, drawId }).success).toBe(true);
    for (const m of matchUps().filter((each) => each.structureName === 'Qualifying' && each.roundNumber === 1))
      if (m.matchUpStatus !== BYE) enter(m.matchUpId, { winningSide: 1, score });
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    enter(final().matchUpId, outcome);
    const winner = final().sides?.find((side) => side.sideNumber === 1)?.participantId;
    expect(places(winner)).toBe(1);
    for (const again of outcomes) {
      enter(final().matchUpId, again);
      expect(places(winner)).toBe(1);
    }
    const calls = recorded.mock.calls.length;
    recorded.mockRestore();
    expect(calls).toBe(0);
  });
});
