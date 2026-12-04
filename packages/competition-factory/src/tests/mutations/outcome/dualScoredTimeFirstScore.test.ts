import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLES_MATCHUP, SINGLES_MATCHUP, TEAM } from '@Constants/matchUpTypes';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';

/**
 * A TEAM dual not yet decided keeps the time of its first score, and a dual its lines decide carries its last line's.
 * Both hold for a record written before 8.0, where no dual carries a `scoredTime` (and its lines may carry none
 * either), as for one 8.0 wrote. A result entered on the dual itself (a double exit, or COMPLETED with no winner) is
 * not decided by its lines and is stamped with the time of the call.
 */

const drawId = 'd';
const day = '2026-12-04';
const at = (clock: string) => `${day}T${clock}:00.000Z`;

afterEach(() => setClock());

type Legacy = 'none' | 'dual' | 'dualAndLines';

function storedMatchUps(record = tournamentEngine.getTournament().tournamentRecord): MatchUp[] {
  return record.events
    .flatMap((event) => event.drawDefinitions ?? [])
    .flatMap((draw) => draw.structures ?? [])
    .flatMap((structure) => structure.matchUps ?? [])
    .flatMap((matchUp) => [matchUp, ...(matchUp.tieMatchUps ?? [])]);
}
const stored = (matchUpId: string) => storedMatchUps().find((m) => m.matchUpId === matchUpId)!;

function setup(tieFormatName: string) {
  setClock(at('08:00'));
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(tieFormatName) }],
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const dual = tournamentEngine
    .allTournamentMatchUps({ inContext: true })
    .matchUps.find((m) => m.matchUpType === TEAM && m.roundNumber === 1)!;
  return { dual, lines: dual.tieMatchUps! };
}

function scoreLine(matchUpId: string, clock: string) {
  setClock(at(clock));
  const outcome = { winningSide: 1 };
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
}

/** the record as a release before 8.0 left it: no dual carries a scoredTime, and with `dualAndLines` no line does */
function asStoredBefore8(dualId: string, legacy: Legacy) {
  if (legacy === 'none') return;
  const { tournamentRecord } = tournamentEngine.getTournament();
  for (const matchUp of storedMatchUps(tournamentRecord)) {
    const isDual = matchUp.matchUpId === dualId;
    const isLine = matchUp.matchUpId !== dualId && !!matchUp.collectionId;
    if (isDual || (legacy === 'dualAndLines' && isLine)) delete matchUp.schedule?.scoredTime;
  }
  tournamentEngine.setState(tournamentRecord);
}

const singles = (lines: MatchUp[]) => lines.filter((line) => line.matchUpType === SINGLES_MATCHUP);
const doubles = (lines: MatchUp[]) => lines.filter((line) => line.matchUpType === DOUBLES_MATCHUP);

it.each<Legacy>(['none', 'dual', 'dualAndLines'])(
  'dates a dual its lines decide from its last line (record written: %s)',
  (legacy) => {
    const { dual, lines } = setup('DOMINANT_DUO');
    scoreLine(lines[0].matchUpId, '09:00');
    asStoredBefore8(dual.matchUpId, legacy);
    scoreLine(lines[1].matchUpId, '10:00');
    expect(stored(dual.matchUpId)).toMatchObject({ winningSide: 1, schedule: { scoredTime: at('10:00') } });
  },
);

it.each<Legacy>(['none', 'dual'])(
  'keeps the first score time of a dual a second line leaves undecided (record written: %s)',
  (legacy) => {
    const { dual, lines } = setup('COLLEGE_DEFAULT');
    scoreLine(singles(lines)[0].matchUpId, '09:00');
    asStoredBefore8(dual.matchUpId, legacy);
    scoreLine(singles(lines)[1].matchUpId, '10:00');
    const after = stored(dual.matchUpId);
    expect(after.winningSide).toBeUndefined();
    expect(after.schedule?.scoredTime).toBe(at('09:00'));
  },
);

it('dates an undecided dual from its earliest timed line when an older line carries no time', () => {
  const { dual, lines } = setup('COLLEGE_DEFAULT');
  scoreLine(singles(lines)[0].matchUpId, '09:00');
  asStoredBefore8(dual.matchUpId, 'dualAndLines');
  scoreLine(singles(lines)[1].matchUpId, '10:00');
  const after = stored(dual.matchUpId);
  expect(after.winningSide).toBeUndefined();
  // the 09:00 line holds no time, so the earliest time the dual's lines hold is the line just written
  expect(after.schedule?.scoredTime).toBe(at('10:00'));
});

it.each<Legacy>(['dual', 'dualAndLines'])(
  'leaves unstamped a dual whose result a line does not change (record written: %s)',
  (legacy) => {
    const { dual, lines } = setup('COLLEGE_DEFAULT');
    scoreLine(singles(lines)[0].matchUpId, '09:00');
    asStoredBefore8(dual.matchUpId, legacy);
    const before = stored(dual.matchUpId);
    // one doubles line of three decides no doubles point, so the dual's tally stays 1-0
    scoreLine(doubles(lines)[0].matchUpId, '10:00');
    const after = stored(dual.matchUpId);
    expect(after.score).toEqual(before.score);
    expect(after.schedule?.scoredTime).toBeUndefined();
  },
);

it('keeps the first score time of a dual a line does not change, on a record 8.0 wrote', () => {
  const { dual, lines } = setup('COLLEGE_DEFAULT');
  scoreLine(singles(lines)[0].matchUpId, '09:00');
  scoreLine(doubles(lines)[0].matchUpId, '10:00');
  expect(stored(dual.matchUpId).schedule?.scoredTime).toBe(at('09:00'));
});

it.each([
  ['DOUBLE_WALKOVER', { matchUpStatus: DOUBLE_WALKOVER }],
  ['DOUBLE_DEFAULT', { matchUpStatus: 'DOUBLE_DEFAULT' }],
])('stamps a %s entered on the dual itself with the time of the call', (_, outcome) => {
  const { dual, lines } = setup('DOMINANT_DUO');
  scoreLine(lines[0].matchUpId, '09:00');
  setClock(at('10:00'));
  const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: dual.matchUpId, outcome });
  expect(result.success).toBe(true);
  expect(stored(dual.matchUpId)).toMatchObject({ matchUpStatus: outcome.matchUpStatus });
  expect(stored(dual.matchUpId).schedule?.scoredTime).toBe(at('10:00'));
});
