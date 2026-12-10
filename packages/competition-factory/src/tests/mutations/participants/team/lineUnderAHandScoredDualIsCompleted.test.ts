import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED, IN_PROGRESS, RETIRED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * A LINE SCORED UNDER A HAND-SCORED DUAL IS COMPLETED. A dual whose auto-calc is disabled is scored by hand, and its
 * lines continue to be scored. A line written there with a winner and no status was stored `TO_BE_PLAYED` holding the
 * winner: the hand-scored route kept the call's status as given, where every other route writes a winner with no
 * status `COMPLETED`. A status the call names is still kept, and the dual's own result is not touched by its lines.
 */
const all = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps;
const firstDual = (): any => all().find((m: any) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 1);
const lineOf = (lineId: string) => firstDual().tieMatchUps.find((line: any) => line.matchUpId === lineId);

function handScoredDual() {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'd', drawSize: 8, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
  const dual = firstDual();
  const result = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: TO_BE_PLAYED },
    matchUpId: dual.matchUpId,
    disableAutoCalc: true,
    drawId: 'd',
  });
  expect(result.success).toEqual(true);
  // CONTROL: the dual is hand-scored, and undecided
  const stored = tournamentEngine.findMatchUp({ drawId: 'd', matchUpId: dual.matchUpId }).matchUp;
  expect(stored.disableAutoCalc ?? stored._disableAutoCalc).toEqual(true);
  expect(firstDual().winningSide).toBeUndefined();
  return dual;
}

function expectDualUntouched(dualId: string) {
  const dual = firstDual();
  expect(dual.matchUpId).toEqual(dualId);
  expect(dual.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(dual.winningSide).toBeUndefined();
  const stored = tournamentEngine.findMatchUp({ drawId: 'd', matchUpId: dualId }).matchUp;
  expect(stored.disableAutoCalc ?? stored._disableAutoCalc).toEqual(true);
}

describe('a line under a hand-scored dual', () => {
  it('written with a winner and a score, and no status, is COMPLETED', () => {
    const dual = handScoredDual();
    const lineId = dual.tieMatchUps[1].matchUpId;
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: lineId, outcome }).success).toEqual(true);
    const line = lineOf(lineId);
    expect([line.matchUpStatus, line.winningSide, line.score.scoreStringSide1]).toEqual([COMPLETED, 1, '6-1 6-1']);
    expectDualUntouched(dual.matchUpId);
  });

  it('written with a winner alone, and no status, is COMPLETED', () => {
    const dual = handScoredDual();
    const lineId = dual.tieMatchUps[2].matchUpId;
    const result = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: lineId, outcome: { winningSide: 2 } });
    expect(result.success).toEqual(true);
    const line = lineOf(lineId);
    expect([line.matchUpStatus, line.winningSide]).toEqual([COMPLETED, 2]);
    expectDualUntouched(dual.matchUpId);
  });

  it('keeps a status the call names', () => {
    const dual = handScoredDual();
    const lineId = dual.tieMatchUps[1].matchUpId;
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({
      matchUpStatus: RETIRED,
      scoreString: '6-1 3-0',
      winningSide: 1,
    });
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: lineId, outcome }).success).toEqual(true);
    expect([lineOf(lineId).matchUpStatus, lineOf(lineId).winningSide]).toEqual([RETIRED, 1]);

    const other = dual.tieMatchUps[2].matchUpId;
    const partial = mocksEngine.generateOutcomeFromScoreString({ matchUpStatus: IN_PROGRESS, scoreString: '6-1 2-2' });
    const result = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: other, outcome: partial.outcome });
    expect(result).toEqual(expect.objectContaining({ success: true }));
    expect([lineOf(other).matchUpStatus, lineOf(other).winningSide]).toEqual([IN_PROGRESS, undefined]);
    expectDualUntouched(dual.matchUpId);
  });
});
