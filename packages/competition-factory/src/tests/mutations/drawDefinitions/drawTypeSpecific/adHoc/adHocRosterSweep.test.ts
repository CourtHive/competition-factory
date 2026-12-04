import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { appendFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// constants
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { AD_HOC, MAIN, SWISS } from '@Constants/drawDefinitionConstants';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * THE AD HOC ROSTER SWEEP. Randomized sequences of results (a score, a changed winner, a clear, a walkover, a double
 * walkover) and new rounds over AD_HOC, SWISS and league (AD_HOC TEAM) draws. Every result on an undecided matchUp is
 * also undone at once and the record compared with the one before it (a do/undo round trip), and after every step the
 * draw's checkers are run. Each step's observable outcome (the call's refusal, every listed participant's tally, the
 * SWISS standings and each new round's pairings) is written to `ADHOC_ROSTER_SWEEP_OUT`, so that a run of the same
 * sweep on another build can be compared with this one step by step (`scripts/adHocRosterSweepCompare.mjs`).
 *
 * Gated (`ADHOC_ROSTER_SWEEP=1`), as the double-exit sweep is. `ADHOC_ROSTER_SWEEP_SEEDS` sets the seeds per draw type.
 */

const enabled = process.env.ADHOC_ROSTER_SWEEP === '1';
const OUT = process.env.ADHOC_ROSTER_SWEEP_OUT;
const SEEDS = Number(process.env.ADHOC_ROSTER_SWEEP_SEEDS ?? 50);
const STEPS = 24;
const CLEARED = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
const KINDS = ['AD_HOC', 'SWISS', 'LEAGUE'] as const;
type Kind = (typeof KINDS)[number];

function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** write stamps, and an empty score, which a clear leaves where generation wrote none (not the roster's concern) */
const STAMPS = new Set(['updatedAt', 'factory', 'createdAt']);
const comparable = (value: any): any => {
  if (Array.isArray(value)) return value.map(comparable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, child]) => !STAMPS.has(key) && !(key === 'score' && isEmptyScore(child)))
      .map(([key, child]) => [key, comparable(child)]),
  );
};
const isEmptyScore = (score: any) =>
  !score || (typeof score === 'object' && Object.values(score).every((v) => v === '' || v === undefined));

function firstDifference(a: any, b: any, path = ''): string | undefined {
  if (JSON.stringify(a) === JSON.stringify(b)) return undefined;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = firstDifference(a[key], b[key], `${path}.${key}`);
      if (found) return found;
    }
  }
  return `${path}: ${JSON.stringify(a)?.slice(0, 160)} -> ${JSON.stringify(b)?.slice(0, 160)}`;
}

const drawOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition;
const mainOf = (drawId: string) => drawOf(drawId).structures.find((structure: any) => structure.stage === MAIN);
const entrantIds = (drawId: string) => drawOf(drawId).entries.map((entry: any) => entry.participantId);

function generate(kind: Kind, seed: number) {
  setSubscriptions({});
  const drawSize = 5 + (seed % 5);
  const drawProfile =
    kind === 'SWISS'
      ? { drawType: SWISS, drawSize, drawId: 'sweep' }
      : {
          drawType: AD_HOC,
          drawSize: kind === 'LEAGUE' ? Math.min(drawSize, 6) : drawSize,
          automated: true,
          roundsCount: 1,
          drawId: 'sweep',
          ...(kind === 'LEAGUE' ? { eventType: TEAM } : {}),
        };
  const generated = mocksEngine.generateTournamentRecord({
    policyDefinitions: { scoring: { requireParticipantsForScoring: false } },
    drawProfiles: [drawProfile],
    nonRandom: seed,
    setState: true,
  });
  expect(generated.success).toEqual(true);
  if (kind === 'LEAGUE')
    expect(
      generateAndAttachLineUps(tournamentEngine, { drawId: 'sweep', useDefaultEventRanking: true }).success,
    ).toEqual(true);
  if (kind === 'SWISS') addRound(kind, 'sweep', prng(seed));
  return 'sweep';
}

/** a new round: SWISS pairs it; an AD_HOC or league round pairs the entrants at random, one sitting out if odd */
function addRound(kind: Kind, drawId: string, random: () => number) {
  const structureId = mainOf(drawId).structureId;
  if (kind === 'SWISS') {
    const round = tournamentEngine.generateSwissRound({ drawId });
    if (round.error) return { error: round.error?.code };
    const added = tournamentEngine.addAdHocMatchUps({ drawId, structureId, matchUps: round.matchUps });
    return { error: added.error?.code, pairings: pairingsOf(round.matchUps) };
  }
  const ids = entrantIds(drawId).sort((a: string, b: string) => a.localeCompare(b, 'en'));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const participantIdPairings: { participantIds: string[] }[] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) participantIdPairings.push({ participantIds: [ids[i], ids[i + 1]] });
  const round = tournamentEngine.generateAdHocMatchUps({ drawId, structureId, participantIdPairings, newRound: true });
  if (round.error) return { error: round.error?.code };
  const added = tournamentEngine.addAdHocMatchUps({ drawId, structureId, matchUps: round.matchUps });
  return { error: added.error?.code, pairings: pairingsOf(round.matchUps) };
}

const pairingsOf = (matchUps: any[]) =>
  matchUps.map((matchUp) => (matchUp.sides ?? []).map((side: any) => side.participantId ?? '-').join(' v '));

const playable = (drawId: string) =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter((matchUp: any) => !matchUp.collectionId && matchUp.sides?.every((side: any) => side.participantId))
    .sort((a: any, b: any) => a.roundNumber - b.roundNumber || a.matchUpId.localeCompare(b.matchUpId, 'en'));

function result(drawId: string, matchUp: any, op: string, random: () => number) {
  const winningSide = random() < 0.5 ? 1 : 2;
  const set = (matchUpId: string, outcome: any) => tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
  if (op === 'walkover') return [set(matchUp.matchUpId, { matchUpStatus: WALKOVER, winningSide })];
  if (op === 'doubleWalkover') return [set(matchUp.matchUpId, { matchUpStatus: DOUBLE_WALKOVER })];
  const lines = matchUp.matchUpType === TEAM ? matchUp.tieMatchUps : [matchUp];
  if (op === 'clear') {
    // a dual decided by its own walkover is cleared as one; a dual its lines decided, line by line
    const linesDecided = matchUp.tieMatchUps?.some((line: any) => line.winningSide || line.score?.sets?.length);
    if (matchUp.matchUpType === TEAM && !linesDecided) return [set(matchUp.matchUpId, CLEARED)];
    return [...lines].reverse().map((line: any) => set(line.matchUpId, CLEARED));
  }
  const lineWinner = () => {
    if (matchUp.matchUpType !== TEAM) return winningSide;
    return random() < 0.5 ? 1 : 2;
  };
  return lines.map((line: any) =>
    set(
      line.matchUpId,
      mocksEngine.generateOutcome({
        matchUpFormat: line.matchUpFormat ?? 'SET3-S:6/TB7',
        winningSide: lineWinner(),
        matchUpStatusProfile: {},
      }).outcome,
    ),
  );
}

/** what a step leaves to be compared across builds: every listed participant's tally, and SWISS standings */
function observe(kind: Kind, drawId: string) {
  const tallies = Object.fromEntries(
    (mainOf(drawId).positionAssignments ?? [])
      .filter((entry: any) => entry.participantId && entry.tally)
      .map((entry: any) => {
        const t = entry.tally;
        return [
          entry.participantId,
          [
            t.matchUpsWon,
            t.matchUpsLost,
            t.matchUpsDrawn,
            t.setsWon,
            t.setsLost,
            t.gamesWon,
            t.gamesLost,
            t.tieMatchUpsWon,
            t.tieMatchUpsLost,
            t.provisionalOrder,
            t.groupOrder,
          ].join(','),
        ];
      }),
  );
  const standings =
    kind === 'SWISS'
      ? (tournamentEngine.getSwissStandings({ drawId }).standings ?? []).map(
          (s: any) => `${s.participantId}:${s.points}:${s.rank}:${s.buchholz ?? ''}`,
        )
      : undefined;
  return { tallies, standings };
}

function checkers(drawId: string): string[] {
  const drawDefinition = drawOf(drawId);
  const integrity: any = getDrawInconsistencies({ drawDefinition, drawId });
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const violations = getInvariantViolations({ matchUps, drawDefinition });
  return [
    ...(integrity?.valid === false
      ? [`DRAW_INCONSISTENCY ${JSON.stringify(integrity.inconsistencies).slice(0, 200)}`]
      : []),
    ...violations.map((violation: any) => `${violation.rule} ${violation.detail}`),
  ];
}

/** a result and its clear on an undecided matchUp: where the roster, and where the rest of the record, differ after */
function doUndo({ drawId, matchUp, op, random }: { drawId: string; matchUp: any; op: string; random: () => number }) {
  const before = comparable(drawOf(drawId));
  const forward = result(drawId, matchUp, op, random);
  if (forward.some((r: any) => r.error)) return {};
  const now = playable(drawId).find((candidate: any) => candidate.matchUpId === matchUp.matchUpId);
  const back = result(drawId, now, 'clear', random);
  if (back.some((r: any) => r.error)) return {};
  const after = comparable(drawOf(drawId));
  const rosters = (draw: any) => draw.structures.map((structure: any) => structure.positionAssignments);
  const rest = (draw: any) => ({
    ...draw,
    structures: draw.structures.map(({ positionAssignments, ...structure }: any) => structure),
  });
  // the roster's round trip is this change's; anything else a round trip leaves is reported beside it. A re-tally also
  // corrects another matchUp's stale tally (a dual decided by a walkover whose lines were cleared after it): that is
  // reported beside it too, and the round trip judged on the entries and on this matchUp's sides' tallies
  const sideIds = new Set((matchUp.sides ?? []).map((side: any) => side.participantId));
  const ownTallies = (draw: any) =>
    rosters(draw).map((roster: any) =>
      roster?.map(({ tally, ...entry }: any) => (sideIds.has(entry.participantId) ? { ...entry, tally } : entry)),
    );
  const roster = firstDifference(ownTallies(before), ownTallies(after));
  const stale = !roster && firstDifference(rosters(before), rosters(after));
  const residue = firstDifference(rest(before), rest(after));
  return { roster, residue: [stale && `stale tally corrected ${stale}`, residue].filter(Boolean).join('; ') };
}

function sweep(kind: Kind, seed: number) {
  const random = prng(seed * 7919 + KINDS.indexOf(kind));
  const drawId = generate(kind, seed);
  const lines: any[] = [];
  const failures: string[] = [];
  const residues: string[] = [];
  for (let step = 0; step < STEPS; step++) {
    const matchUps = playable(drawId);
    const pick = random();
    let op: string;
    let record: any;
    if (!matchUps.length || pick < 0.12) {
      op = 'round';
      record = addRound(kind, drawId, random);
    } else {
      const matchUp = matchUps[Math.floor(random() * matchUps.length)];
      const decided = !!matchUp.winningSide || matchUp.matchUpStatus === DOUBLE_WALKOVER;
      const ops = decided ? ['change', 'clear', 'clear', 'walkover'] : ['score', 'score', 'walkover', 'doubleWalkover'];
      op = ops[Math.floor(random() * ops.length)];
      if (kind === 'LEAGUE' && op === 'doubleWalkover') op = 'score';

      // a result on a matchUp with none, not even on a line, is undone at once and the record compared: a do/undo
      // round trip (a dual whose lines are part-scored is cleared line by line, taking those lines' results too)
      const linesScored = matchUp.tieMatchUps?.some((line: any) => line.winningSide || line.score?.sets?.length);
      if (!decided && !linesScored) {
        const { roster, residue } = doUndo({ drawId, matchUp, op, random: prng(seed + step) });
        if (roster) failures.push(`ROSTER_DO_UNDO ${kind} seed ${seed} step ${step} ${op}: ${roster}`);
        if (residue) residues.push(`RECORD_DO_UNDO ${kind} seed ${seed} step ${step} ${op}: ${residue}`);
      }
      const outcomes = result(drawId, matchUp, op, random);
      record = { error: outcomes.map((r: any) => r.error?.code).find(Boolean) };
    }
    failures.push(...checkers(drawId).map((finding) => `CHECKER ${kind} seed ${seed} step ${step} ${op}: ${finding}`));
    lines.push({ kind, seed, step, op, ...record, ...observe(kind, drawId) });
  }
  return { lines, failures, residues };
}

test.skipIf(!enabled)(
  'ad hoc roster sweep',
  () => {
    const failures: string[] = [];
    const residues: string[] = [];
    let steps = 0;
    for (const kind of KINDS) {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const run = sweep(kind, seed);
        steps += run.lines.length;
        failures.push(...run.failures);
        residues.push(...run.residues);
        if (OUT) appendFileSync(OUT, run.lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
      }
    }
    if (OUT) appendFileSync(`${OUT}.failures`, [...failures, ...residues].map((line) => `${line}\n`).join(''));
    // the sweep must have looked at something before it can report nothing
    expect(steps).toEqual(KINDS.length * SEEDS * STEPS);
    expect(failures.slice(0, 20)).toEqual([]);
  },
  3_600_000,
);
