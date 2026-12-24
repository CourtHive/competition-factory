import { createSeededRandom, randomSource, setRandomSource } from '@Tools/prng';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayedDraws } from '@Tools/replayedDraws';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

// No qualifying winner here needs a recording, even with recording refused.
const recorder = vi.hoisted(() => ({ refuse: false, ran: 0 }));
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (args) => {
    const recorded = actual.recordWholeCall(args);
    recorder.ran += 1;
    return recorder.refuse ? undefined : recorded;
  };
  return { ...actual, recordWholeCall };
});

// A qualifying final can seat its winner at random. Refusing the recorded copy
// must preserve the draw, the six results, and the next value of the random stream.
const PLACE = { [POLICY_TYPE_PROGRESSION]: { autoPlaceQualifiers: true } };
const REMOVE = { [POLICY_TYPE_PROGRESSION]: { autoRemoveQualifiers: true } };
const cleared = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };

afterEach(() => {
  recorder.refuse = false;

  setRandomSource();
  setClock();
});

const qualifyingMatchUps = () =>
  tournamentEngine
    .allTournamentMatchUps({ contextFilters: { stages: [QUALIFYING] } })
    .matchUps.sort((a: any, b: any) => a.roundNumber - b.roundNumber || a.roundPosition - b.roundPosition);

const seated = () =>
  tournamentEngine
    .allTournamentMatchUps({ contextFilters: { stages: [MAIN] } })
    .matchUps.flatMap((matchUp: any) => matchUp.sides)
    .filter((side: any) => side.qualifier && side.participantId)
    .map((side: any) => `${side.drawPosition}:${side.participantId}`)
    .sort();

/**
 * Four qualifying finals feeding eight main draw qualifier seats: the finals are won (each seats its qualifier), the
 * first is cleared (its qualifier is taken out) and won again, every call seeded as `seeds` says.
 */
function play(seeds: { configured?: number; nonRandom?: number }, refuse = false) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId: 'd',
        drawSize: 32,
        qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] }],
      },
    ],
    nonRandom: 7,
    setState: true,
  });
  const win = (matchUpId: string, params: Record<string, unknown> = {}) =>
    tournamentEngine.setMatchUpStatus({
      outcome: mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome,
      drawId: 'd',
      matchUpId,
      ...params,
    });
  const finals = qualifyingMatchUps().filter((matchUp: any) => matchUp.finishingRound === 1);
  expect(finals).toHaveLength(4);
  for (const matchUp of qualifyingMatchUps().filter((matchUp: any) => matchUp.finishingRound !== 1)) {
    expect(win(matchUp.matchUpId).success).toEqual(true);
  }

  recorder.refuse = refuse;
  recorder.ran = 0;
  if (seeds.configured !== undefined) setRandomSource(seeds.configured);
  const predictions =
    seeds.nonRandom === undefined && seeds.configured !== undefined ? createSeededRandom(seeds.configured) : undefined;
  const seeded = (step: number) => (seeds.nonRandom === undefined ? {} : { nonRandom: seeds.nonRandom + step });
  const results: any[] = [];
  const seats: string[][] = [];
  const call = (result: any) => {
    results.push(result);
    seats.push(seated());
  };
  const place = (matchUpId: string, step: number) => {
    // The draw selects a match. If both sides are reserved, the first free one is used.
    const candidates = tournamentEngine
      .allTournamentMatchUps({ contextFilters: { stages: [MAIN] } })
      .matchUps.map((m: any) => m.sides?.find((s: any) => s.qualifier && !s.participantId)?.drawPosition)
      .filter(Boolean);
    const expected = predictions && candidates[Math.floor(predictions() * candidates.length)];
    const before = seated();
    call(win(matchUpId, { policyDefinitions: PLACE, ...seeded(step) }));
    if (predictions) {
      const added = seated().filter((seat: string) => !before.includes(seat));
      expect(added).toHaveLength(1);
      expect(added[0].split(':')[0]).toBe(String(expected));
    }
  };
  finals.forEach((final: any, at: number) => place(final.matchUpId, at));
  call(
    tournamentEngine.setMatchUpStatus({
      matchUpId: finals[0].matchUpId,
      policyDefinitions: REMOVE,
      outcome: cleared,
      drawId: 'd',
      ...seeded(4),
    }),
  );
  place(finals[0].matchUpId, 5);
  const next = randomSource()();
  recorder.refuse = false;
  return {
    results: results.map(({ stack: _stack, ...result }) => result),
    record: canonicalJson(tournamentEngine.getTournament().tournamentRecord),
    recordings: recorder.ran,
    seats,
    next,
  };
}

const SEEDS = [11, 12, 13, 14, 15];

function expectRecordedAndRefusedDraws(seeds: { configured?: number; nonRandom?: number }) {
  const recorded = play(seeds);
  const refused = play(seeds, true);
  for (const run of [recorded, refused]) {
    expect(run.results.map((result) => result.error)).toEqual(run.results.map(() => undefined));
    expect(run.seats.map((seats) => seats.length)).toEqual([1, 2, 3, 4, 3, 4]);
    expect(run.recordings).toBe(0);
    expect(run.results.map((result) => result.qualifierPlaced)).toEqual([true, true, true, true, undefined, true]);
    expect(run.results[4].qualifierRemoved).toBe(true);
    expect(run.seats[4]).toEqual(run.seats[3].filter((seat) => seat !== run.seats[0][0]));
    if (seeds.configured !== undefined) {
      // Four awards and a re-entry each draw once. A per-call seed leaves the configured stream untouched.
      const stream = createSeededRandom(seeds.configured);
      if (seeds.nonRandom === undefined) for (let i = 0; i < 5; i++) stream();
      expect(run.next).toBe(stream());
    }
  }
  expect(refused.seats).toEqual(recorded.seats);
  expect(refused.results).toEqual(recorded.results);
  expect(refused.record).toEqual(recorded.record);
  expect(refused.next).toEqual(recorded.next);
}

describe('a qualifying award takes its random draw once', () => {
  it.each(SEEDS)(
    'configured seed %i preserves the seats and the random stream when recording is refused',
    (configured) => {
      expectRecordedAndRefusedDraws({ configured });
    },
  );

  it.each(SEEDS)(
    'per-call seed %i preserves the seats and the random stream when recording is refused',
    (nonRandom) => {
      expectRecordedAndRefusedDraws({ nonRandom, configured: 3 });
    },
  );

  it('the seat is a draw: seeds seat the qualifiers differently', () => {
    const seats = SEEDS.map((configured) => play({ configured }).seats.at(-1)?.join());
    expect(new Set(seats).size).toBeGreaterThan(1);
  });
});

describe('replayedDraws', () => {
  it('hands a later run the draws an earlier run took, then reads the source', () => {
    setRandomSource(5);
    const draws = replayedDraws();
    const first = draws.record(() => [randomSource()(), randomSource()()]);
    // the source stands two draws on, and a replay reads none of them again
    const replayed = draws.replay(() => [randomSource()(), randomSource()(), randomSource()()]);
    expect(replayed.slice(0, 2)).toEqual(first);
    const after = randomSource()();
    setRandomSource(5);
    const alone = [randomSource()(), randomSource()(), randomSource()(), randomSource()()];
    expect([...replayed, after]).toEqual(alone);
  });

  it('reads nothing and scopes nothing for a run that follows no draw', () => {
    setRandomSource(5);
    const source = randomSource();
    const draws = replayedDraws();
    expect(draws.record(() => 'ran')).toEqual('ran');
    expect(draws.replay(() => randomSource())).toBe(source);
  });

  it('a second recording starts from the first draw too', () => {
    setRandomSource(5);
    const draws = replayedDraws();
    const first = draws.record(() => randomSource()());
    const second = draws.record(() => [randomSource()(), randomSource()()]);
    expect(second?.[0]).toEqual(first);
    expect(draws.replay(() => [randomSource()(), randomSource()()])).toEqual(second);
  });

  it('a source that threw throws the same error again, and is not read again for it', () => {
    let reads = 0;
    setRandomSource(() => {
      reads += 1;
      return reads === 2 ? 2 : 0.25;
    });
    const draws = replayedDraws();
    const run = () => {
      const values: unknown[] = [randomSource()()];
      try {
        randomSource()();
      } catch (error) {
        values.push((error as Error).message);
      }
      return values;
    };
    const first = draws.record(run);
    expect(first?.[1]).toMatch(/DEGENERATE_RANDOM_SOURCE/);
    expect(draws.replay(run)).toEqual(first);
    expect(reads).toEqual(2);
  });

  it('each run reads through a function of its own', () => {
    const draws = replayedDraws();
    const sources = new Set([draws.record(() => randomSource()), draws.record(() => randomSource())]);
    draws.record(() => randomSource()());
    sources.add(draws.replay(() => randomSource()));
    expect(sources.size).toEqual(3);
  });

  it('stands as the configured source for a provider without the call-stream hooks', async () => {
    const { setStateProvider } = await import('@Global/state/globalState');
    const syncGlobalState = (await import('@Global/state/syncGlobalState')).default;
    try {
      setStateProvider({ ...syncGlobalState, getCallRandomSource: undefined, setCallRandomSource: undefined });
      setRandomSource(5);
      const draws = replayedDraws();
      const first = draws.record(() => [randomSource()(), randomSource()()]);
      expect(first).toHaveLength(2);
      expect(draws.replay(() => [randomSource()(), randomSource()()])).toEqual(first);
      const after = randomSource()();
      setRandomSource(5);
      expect([...(first ?? []), after]).toEqual([randomSource()(), randomSource()(), randomSource()()]);
    } finally {
      setStateProvider(syncGlobalState);
    }
  });

  it('refuses, before the run, where the provider keeps a stream of its own', async () => {
    const { setStateProvider, getCallRandomSource } = await import('@Global/state/globalState');
    const syncGlobalState = (await import('@Global/state/syncGlobalState')).default;
    const fixed = () => 0.5;
    try {
      setStateProvider({ ...syncGlobalState, getCallRandomSource: () => fixed, setCallRandomSource: undefined });
      expect(getCallRandomSource()).toBe(fixed);
      const draws = replayedDraws();
      const run = vi.fn(() => randomSource()());
      expect(draws.record(run)).toBeUndefined();
      expect(run).not.toHaveBeenCalled();
      // and a run that follows reads the provider's stream itself
      expect(draws.replay(() => randomSource())).toBe(fixed);
    } finally {
      setStateProvider(syncGlobalState);
    }
  });
});
