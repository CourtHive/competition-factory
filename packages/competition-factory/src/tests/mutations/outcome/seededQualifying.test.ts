import { rng } from '@Tests/testHarness/exitPropagation/sweep';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { canonicalJson } from '@Tools/canonicalJson';
import { getTournamentRecords } from '@Global/state/globalState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import type { Tournament } from '@Types/tournamentTypes';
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
 * QUALIFYING RESULTS ENTERED, CHANGED AND CLEARED AT RANDOM, from fixed seeds, together with those of the main draw. A refused call
 * has changed nothing, and results alone always leave a consistent draw.
 */
const drawId = 'seeded-qualifying';
const STEPS = 18;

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

type Entry = 'refused' | 'accepted';

/** makes the call, and holds a refusal to having changed nothing */
function make(at: string, call: () => { error?: unknown }): Entry {
  const before = canonicalJson(record());
  const { error } = call();
  if (!error) return 'accepted';
  expect(canonicalJson(record()), at).toEqual(before);
  return 'refused';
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

/** a result entered, changed or cleared, half of the time on a line where the matchUp is a team's */
function enterResult(random: () => number, policyDefinitions: PolicyDefinitions, at: string) {
  const all = matchUps().filter(({ collectionId }) => !collectionId);
  const decided = all.filter((m) => m.matchUpStatus !== BYE && (m.winningSide || isDouble(m.matchUpStatus)));
  const open = all.filter((m) => !m.winningSide && m.sides?.filter((side) => side.participantId).length === 2);
  const correcting = decided.length && random() < 0.4;
  const pool = correcting || !open.length ? decided : open;
  if (!pool.length) return;
  const matchUp = pool[Math.floor(random() * pool.length)];
  const lines = matchUp.tieMatchUps ?? [];
  const line = lines.length && random() < 0.5 ? lines[Math.floor(random() * lines.length)] : undefined;
  const target = (line ?? matchUp) as HydratedMatchUp;
  const held = line ? !!line.winningSide : decided.includes(matchUp);
  const outcome = chooseOutcome(random, target, held, lines.length > 0 && !line);
  const propagateExitStatus = [true, true, false, undefined][Math.floor(random() * 4)];
  make(`${at} ${matchUp.structureName} ${matchUp.roundNumber}/${matchUp.roundPosition}`, () =>
    engine.setMatchUpStatus({
      matchUpId: target.matchUpId,
      propagateExitStatus,
      policyDefinitions,
      outcome,
      drawId,
    }),
  );
}

describe.each([true, false])('qualifiers placed and removed automatically: %s', (automatic) => {
  it('the draw stays consistent, and a refused call changes nothing', () => {
    let placed = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = rng(seed * 7919);
      const policyDefinitions = generate(random, seed, automatic);
      const reserved = () =>
        matchUps().filter((m) => m.stage === 'MAIN' && m.sides?.some((side) => side.qualifier && side.participantId));
      for (let step = 0; step < STEPS; step += 1) {
        const at = `seed ${seed} step ${step}`;
        enterResult(random, policyDefinitions, at);
        expect(drawInvariants(record()), at).toEqual([]);
        placed += reserved().length;
      }
    }
    expect(placed > 0).toBe(automatic);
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
