import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';

import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';

import { BYE } from '@Constants/matchUpStatusConstants';

// Position 1 reached round two on a BYE. When it wins on correction,
// the new loser already won in round one. Its consolation seat becomes
// a BYE and the opponent in position 4 advances.
const v1Writes = vi.hoisted(() => ({ count: 0 }));
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { inDraftWrites } = await import('@Global/state/withDraftWrites');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      // a write to a copy of the record is the recorded call's reading of v1: v1 was not asked
      if (!inDraftWrites()) v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

const won = (winningSide: 1 | 2) => generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;

function flipped() {
  setClock('2026-10-26T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, participantsCount: 7, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  const find = (roundNumber: number, roundPosition: number) =>
    tournamentEngine
      .allDrawMatchUps({ drawId: 'd', inContext: true })
      .matchUps.find(
        (matchUp: any) =>
          matchUp.structureName === 'Main' &&
          matchUp.roundNumber === roundNumber &&
          matchUp.roundPosition === roundPosition,
      );
  tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: find(1, 2).matchUpId, outcome: won(1) });
  const final = find(2, 1);
  tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: final.matchUpId, outcome: won(2) });

  setClock('2026-10-26T00:01:00.000Z');
  v1Writes.count = 0;
  const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const { stack: _stack, ...result } = tournamentEngine.setMatchUpStatus({
    allowChangePropagation: true,
    matchUpId: final.matchUpId,
    outcome: won(1),
    drawId: 'd',
  });
  expect(recorder).not.toHaveBeenCalled();
  expect(result).not.toHaveProperty('context');
  const matches = tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps;
  const seat = matches.find((m) => m.matchUpId === final.loserMatchUpId);
  expect(seat?.matchUpStatus).toBe(BYE);
  expect(matches.find((m) => m.matchUpId === seat?.winnerMatchUpId)?.drawPositions).toEqual([4]);
  return { result, v1Writes: v1Writes.count, record: canonicalJson(tournamentEngine.getTournament().tournamentRecord) };
}

it("reserves the ineligible loser's seat and advances the waiting player", () => {
  const v1 = flipped();
  expect(v1.result.success).toEqual(true);

  const differential = flipped();
  expect(differential.result).toEqual(v1.result);
  expect(differential.record).toEqual(v1.record);

  expect(differential.v1Writes).toEqual(0);
});
