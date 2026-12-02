import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';

import { firstPlayable } from '@Tests/testHarness/exitPropagation/driver';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { captureRecord, compareRecord } from '@Tools/recordDiff';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { cloneState } from '@Tools/cloneState';
import { performance } from 'node:perf_hooks';
import { expect, it, vi } from 'vitest';
import fs from 'node:fs';

// constants
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  QUALIFYING,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

const { LAVER_CUP } = tieFormatConstants;

/**
 * Measures setMatchUpStatus as each draw grows. TEAM rows separate the line
 * that decides a dual from its other lines. Copy costs use the completed draw.
 * Run with COST_CURVE=1. COST_CURVE_REPEATS defaults to four, COST_CURVE_ONLY
 * selects a draw by label, and OUT writes the JSON and Markdown reports.
 */

const hydrations = { count: 0 };

vi.mock('@Query/matchUps/drawMatchUps', async (importOriginal) => {
  const actual: any = await importOriginal();
  const counted =
    (original: (...args: any[]) => any) =>
    (...args: any[]) => {
      const params = args[0];
      if (params?.inContext || params?.nextMatchUps || params?.contextFilters) hydrations.count += 1;
      return original(...args);
    };
  return {
    ...actual,
    getAllDrawMatchUps: counted(actual.getAllDrawMatchUps),
    getDrawMatchUps: counted(actual.getDrawMatchUps),
  };
});

/**
 * `qualifying`: a qualifying structure of 16 feeding 4 qualifiers into a main draw of 32, under the progression
 * policy given (the three qualifier flags are `false` by default: a qualifying result then writes nothing into the
 * main draw). Played in three phases: qualifying to completion; then each qualifier-producing matchUp corrected
 * while the main draw is unplayed (a flipped winner replaces the qualifier, a cleared result removes them, the
 * re-entered result places them again); then the main draw.
 */
type Config = {
  /** the progression policy's qualifier flags; none given is the default policy (all three off) */
  qualifying?: { policy?: Record<string, boolean> };
  /** a named tieFormat for a TEAM draw; none is the mock default (STANDARD: 6 singles, 3 doubles) */
  tieFormatName?: string;
  eventType?: string;
  drawType: string;
  drawSize: number;
  label: string;
};
const AUTO_QUALIFIERS = { autoPlaceQualifiers: true, autoReplaceQualifiers: true, autoRemoveQualifiers: true };
const CONFIGS: Config[] = [
  ...[32, 64, 128, 256].map((drawSize) => ({ label: `SE ${drawSize}`, drawType: SINGLE_ELIMINATION, drawSize })),
  { label: 'FIC 64', drawType: FEED_IN_CHAMPIONSHIP, drawSize: 64 },
  { label: 'RR 32', drawType: ROUND_ROBIN, drawSize: 32 },
  { label: 'DE 64', drawType: DOUBLE_ELIMINATION, drawSize: 64 },
  { label: 'COMPASS 64', drawType: COMPASS, drawSize: 64 },
  ...[16, 32, 64].map((drawSize) => ({
    label: `TEAM SE ${drawSize}`,
    drawType: SINGLE_ELIMINATION,
    eventType: TEAM,
    drawSize,
  })),
  // more lines per dual; the USTA formats are not used: default lineups leave 20-40% of their lines refused
  {
    label: 'TEAM SE 16, LAVER_CUP',
    drawType: SINGLE_ELIMINATION,
    drawSize: 16,
    eventType: TEAM,
    tieFormatName: LAVER_CUP,
  },
  // its first-match loser link sends a loser on only from their first match played (not a plain LOSER link)
  { label: 'FMLC 64', drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 64 },
  // setMatchUpStatus across the qualifying link, with the policy's flags off (the default) and on
  { label: 'Q16→SE 32, default', drawType: SINGLE_ELIMINATION, drawSize: 32, qualifying: {} },
  { label: 'Q16→SE 32, auto', drawType: SINGLE_ELIMINATION, drawSize: 32, qualifying: { policy: AUTO_QUALIFIERS } },
];
const { outcome: PLAYED } = generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
// the score string is read from the winner's side
const { outcome: FLIPPED } = generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 });

/** a TEAM line result that decided its dual, one that did not, or any other call */
type Kind = 'decides' | 'line' | 'other';
type Run = { calls: number; ms: number[]; hydrations: number[]; refused: number; kinds: Kind[] };

/** generate the draw and complete it, timing every `setMatchUpStatus`; the harness's own reads are not counted */
function complete(config: Config): Run {
  setSubscriptions({});
  const drawId = 'curve';
  const qualifying = config.qualifying && {
    qualifyingProfiles: [
      { roundTarget: 1, structureProfiles: [{ stageSequence: 1, drawSize: 16, qualifyingPositions: 4 }] },
    ],
  };
  const generated: any = mocksEngine.generateTournamentRecord({
    // an empty policy is refused (ERR_INVALID_VALUES), so the default is no progression policy at all
    ...(config.qualifying?.policy
      ? { policyDefinitions: { [POLICY_TYPE_PROGRESSION]: config.qualifying.policy } }
      : {}),
    drawProfiles: [
      {
        ...(config.eventType ? { eventType: config.eventType } : {}),
        ...(config.tieFormatName ? { tieFormat: resolveTieFormat(config.tieFormatName) } : {}),
        ...qualifying,
        drawType: config.drawType,
        drawSize: config.drawSize,
        drawId,
      },
    ],
    nonRandom: 1,
    setState: true,
  });
  // CONTROL: a refused generation sets no state, and would time nothing (or the previous draw)
  expect(generated.error, `${config.label}: generated`).toBeUndefined();
  expect(generated.drawIds).toContain(drawId);
  if (config.eventType === TEAM)
    expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId }).success).toEqual(true);

  const run: Run = { calls: 0, ms: [], hydrations: [], refused: 0, kinds: [] };
  const dualDecided = (tieId?: string) =>
    !!tieId && !!getDrawMatchUps(drawId).find((matchUp: any) => matchUp.matchUpId === tieId)?.winningSide;
  const enter = (matchUpId: string, outcome: any, tieId?: string) => {
    const decidedBefore = dualDecided(tieId);
    const before = hydrations.count;
    const started = performance.now();
    const result: any = tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId });
    run.ms.push(performance.now() - started);
    run.hydrations.push(hydrations.count - before);
    run.calls += 1;
    if (!result.success) run.refused += 1;
    // read after the timed call, so neither the time nor the hydration count includes it
    let kind: Kind = 'other';
    if (tieId) kind = !decidedBefore && dualDecided(tieId) ? 'decides' : 'line';
    run.kinds.push(kind);
    return !!result.success;
  };
  const playOut = (inScope: (matchUp: any) => boolean) => {
    const skip = new Set<string>();
    for (let guard = 0; guard < 5000; guard++) {
      const target = firstPlayable(getDrawMatchUps(drawId).filter(inScope), skip);
      if (!target) break;
      if (!enter(target.matchUpId, PLAYED, target.matchUpTieId)) skip.add(target.matchUpId);
    }
  };
  if (config.qualifying) {
    const isQualifying = (matchUp: any) => matchUp.stage === QUALIFYING;
    playOut(isQualifying);
    const qualifyingMatchUps = getDrawMatchUps(drawId).filter(isQualifying);
    const lastRound = Math.max(...qualifyingMatchUps.map((matchUp: any) => matchUp.roundNumber));
    const producers = qualifyingMatchUps.filter((matchUp: any) => matchUp.roundNumber === lastRound);
    // CONTROL: four qualifiers, each from a qualifying matchUp that was played
    expect(producers.map((matchUp: any) => matchUp.winningSide).filter(Boolean)).toHaveLength(4);
    for (const { matchUpId } of producers) {
      // CONTROL: each correction is accepted, or the path it names was never measured
      expect(enter(matchUpId, FLIPPED), 'flip').toEqual(true); // autoReplaceQualifiers: the other participant qualifies
      expect(enter(matchUpId, toBePlayed), 'clear').toEqual(true); // autoRemoveQualifiers: nobody qualifies from it
      expect(enter(matchUpId, PLAYED), 're-enter').toEqual(true); // autoPlaceQualifiers: placed again
    }
    // CONTROL: the corrections crossed the link, or (flags off) did not: placed qualifiers in the main draw
    const placed = getDrawMatchUps(drawId)
      .filter((matchUp: any) => matchUp.stage !== QUALIFYING)
      .flatMap((matchUp: any) => matchUp.sides ?? [])
      .filter((side: any) => side?.qualifier && side.participantId).length;
    expect(placed, `${config.label}: qualifiers placed in the main draw`).toEqual(
      config.qualifying.policy?.autoPlaceQualifiers ? 4 : 0,
    );
  }
  playOut(() => true);

  return run;
}

/** what S1's differential would add per call on this record: a shadow clone, and the A3.2 capture + comparison */
function copyCost(samples = 5) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  const time = (fn: () => void) => {
    const started = performance.now();
    for (let i = 0; i < samples; i++) fn();
    return (performance.now() - started) / samples;
  };
  const captured = captureRecord(tournamentRecord);
  return {
    clone: time(() => cloneState({ tournamentRecord })),
    capture: time(() => captureRecord(tournamentRecord)),
    compare: time(() => compareRecord(captured, tournamentRecord)),
  };
}

/** each kind's calls, ms per call (all repeats) and hydrations per call (the first repeat, as the row does) */
function splitByKind(runs: Run[]) {
  const kinds: Kind[] = ['decides', 'line'];
  return Object.fromEntries(
    kinds.map((kind) => {
      const pick = (run: Run, values: number[]) => values.filter((_, index) => run.kinds[index] === kind);
      return [
        kind,
        {
          calls: runs[0].kinds.filter((each) => each === kind).length,
          msPerCall: mean(runs.map((run) => mean(pick(run, run.ms)))),
          hydrationsPerCall: mean(pick(runs[0], runs[0].hydrations)),
        },
      ];
    }),
  );
}

/** TEAM line results that decide their dual and those that do not. */
function teamSplitTable(rows: any[]): string[] {
  const team = rows.filter((row) => row.v2.split);
  if (!team.length) return [];
  const cells = (row: any, kind: string) => {
    const split = row.v2.split[kind];
    return [row.config, kind, split.calls, fixed(split.msPerCall), fixed(split.hydrationsPerCall, 1)].join(' | ');
  };
  return [
    '## TEAM line results',
    '',
    '| draw | lines | calls | ms/call | hydrations/call |',
    '|---|---|---:|---:|---:|',
    ...team.flatMap((row) => ['decides', 'line'].map((kind) => '| ' + cells(row, kind) + ' |')),
    '',
  ];
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const fixed = (value: number, digits = 2) => value.toFixed(digits);

it('the control: the harness times every call and sees the hydrations', () => {
  const run = complete({ label: 'SE 8', drawType: SINGLE_ELIMINATION, drawSize: 8 });
  // a draw of 8 is seven matchUps, all played: an instrument that stopped counting would read zero
  expect(run.calls).toEqual(7);
  expect(run.refused).toEqual(0);
  const copies = copyCost(1);
  expect(copies.clone).toBeGreaterThan(0);
});

it('the control: a TEAM draw splits its calls into one deciding line per dual and the rest', () => {
  const run = complete({ label: 'TEAM SE 4', drawType: SINGLE_ELIMINATION, drawSize: 4, eventType: TEAM });
  // three duals of nine lines, every line played: each dual decided once, by the line that reached its value goal
  expect(run.calls).toEqual(27);
  expect(run.refused).toEqual(0);
  expect(run.kinds.filter((kind) => kind === 'decides')).toHaveLength(3);
  expect(run.kinds.filter((kind) => kind === 'line')).toHaveLength(24);
});

it.skipIf(process.env.COST_CURVE !== '1')(
  'the cost curve: ms and hydrations per setMatchUpStatus, as the draw grows',
  () => {
    const repeats = Number(process.env.COST_CURVE_REPEATS ?? 4);
    const rows: any[] = [];
    const only = process.env.COST_CURVE_ONLY; // a label substring, to run part of the curve
    complete(CONFIGS[0]); // warm-up, not recorded
    for (const config of CONFIGS.filter((candidate) => !only || candidate.label.includes(only))) {
      const runs = Array.from({ length: repeats }, () => complete(config));
      const copies = copyCost();
      expect(new Set(runs.map((run) => [run.calls, run.refused].join('/'))).size, config.label).toEqual(1);
      const row = {
        config: config.label,
        copies,
        v2: {
          calls: runs[0].calls,
          refused: runs[0].refused,
          msPerCall: mean(runs.map((run) => mean(run.ms))),
          hydrationsPerCall: mean(runs[0].hydrations),
          ...(config.eventType === TEAM ? { split: splitByKind(runs) } : {}),
        },
      };
      rows.push(row);
    }

    const lines = [
      '',
      `# cost curve — ${repeats} repeats after a warm-up`,
      '',
      '| draw | calls | ms/call | hydrations/call | clone ms | capture ms | compare ms |',
      '|---|---:|---:|---:|---:|---:|---:|',
      ...rows.map(
        ({ config, v2, copies }) =>
          '| ' +
          [
            config,
            v2.calls,
            fixed(v2.msPerCall),
            fixed(v2.hydrationsPerCall, 1),
            fixed(copies.clone),
            fixed(copies.capture),
            fixed(copies.compare),
          ].join(' | ') +
          ' |',
      ),
      '',
      ...teamSplitTable(rows),
    ].join('\n');
    process.stdout.write(lines);
    if (process.env.OUT) {
      fs.writeFileSync(process.env.OUT, JSON.stringify(rows, undefined, 2));
      fs.writeFileSync(process.env.OUT.replace(/\.json$/, '') + '.md', lines);
    }
  },
  3_600_000,
);
