import { rng, SWEEP_DRAW_TYPES } from '@Tests/testHarness/exitPropagation/sweep';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { canonicalJson } from '@Tools/canonicalJson';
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
 * allowed to spread. A refused call
 * has changed nothing, and results alone always leave a consistent draw.
 */
const drawId = 'seeded-corrections';
const STEPS = 18;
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

type Entry = 'refused' | 'accepted';

/** makes the call, and holds a refusal to having changed nothing */
function make(at: string, call: () => { error?: unknown }): Entry {
  const before = canonicalJson(record());
  const { error } = call();
  if (!error) return 'accepted';
  expect(canonicalJson(record()), at).toEqual(before);
  return 'refused';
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

/** a result entered, changed or cleared, half of the time on a line where the matchUp is a team's */
function enterResult(
  random: () => number,
  policyDefinitions: PolicyDefinitions,
  at: string,
  allowChangePropagation?: true,
) {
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
  // A generated move is a single public call. An ordinary team win is
  // steered one line at a time, even when correcting a previous line.
  const ordinary = !outcome.matchUpStatus || outcome.matchUpStatus === 'COMPLETED';
  const selected =
    !line && lines.length && ordinary && outcome.winningSide
      ? (lines.find((candidate) => !candidate.winningSide && candidate.matchUpStatus === TO_BE_PLAYED) ??
        lines.find((candidate) => candidate.winningSide !== outcome.winningSide) ??
        lines[0])
      : target;
  make(`${at} ${matchUp.structureName} ${matchUp.roundNumber}/${matchUp.roundPosition}`, () =>
    engine.setMatchUpStatus({
      matchUpId: selected.matchUpId,
      allowChangePropagation,
      propagateExitStatus,
      policyDefinitions,
      outcome,
      drawId,
    }),
  );
}

/** a BYE placed, an assignment removed, or two positions swapped */
function changePosition(random: () => number, at: string) {
  const structures = record().events?.[0].drawDefinitions?.[0].structures ?? [];
  const structure = structures[random() < 0.7 ? 0 : Math.floor(random() * structures.length)];
  const seats = positionAssignmentsOf(structure) ?? [];
  if (!seats.length) return;
  const seat = () => seats[Math.floor(random() * seats.length)].drawPosition;
  const place = { structureId: structure.structureId, drawId };
  const kind = random();
  make(`${at} position change ${kind}`, () => {
    if (kind < 0.35) return engine.assignDrawPositionBye({ ...place, drawPosition: seat() });
    if (kind < 0.65)
      return engine.removeDrawPositionAssignment({ ...place, replaceWithBye: random() < 0.4, drawPosition: seat() });
    return engine.swapDrawPositionAssignments({ ...place, drawPositions: [seat(), seat()] });
  });
}

describe.each(SWEEP_DRAW_TYPES)('%s', (drawType) => {
  it('results: the draw stays consistent, and a refused call changes nothing', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = rng(seed * 7919);
      const policyDefinitions = generate(random, drawType, seed);
      for (let step = 0; step < STEPS; step += 1) {
        const at = `${drawType} seed ${seed} step ${step}`;
        enterResult(random, policyDefinitions, at);
        expect(drawInvariants(record()), at).toEqual([]);
      }
    }
  });

  it('a changed winner may change the matches that follow: the draw stays consistent', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const random = rng(seed * 104729);
      const policyDefinitions = generate(random, drawType, seed);
      for (let step = 0; step < STEPS; step += 1) {
        const at = `${drawType} seed ${seed} step ${step}`;
        enterResult(random, policyDefinitions, at, true);
        expect(drawInvariants(record()), at).toEqual([]);
      }
    }
  });

  // a position changed by hand can leave a seat empty that a result would fill, so only the refusals are held here
  it.each([
    ['results between position changes', false, 0.35, 40, undefined],
    ['changes that spread, between position changes', false, 0.35, 20, true],
    ['team matches and their lines', true, 0, 16, undefined],
    ['team matches with changes that spread', true, 0.15, 16, true],
  ] as [string, boolean, number, number, true | undefined][])(
    '%s: a refused call changes nothing',
    (_name, team, positions, seeds, spreads) => {
      for (let seed = 1; seed <= seeds; seed += 1) {
        const random = rng(seed * 7919);
        const policyDefinitions = generate(random, drawType, seed, team);
        for (let step = 0; step < STEPS; step += 1) {
          const at = `${drawType} seed ${seed} step ${step}`;
          if (random() < positions) changePosition(random, at);
          else enterResult(random, policyDefinitions, at, spreads);
        }
      }
    },
  );
});
