import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it, vi } from 'vitest';

// constants
import { BYE, COMPLETED, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { CURTIS_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * A LINE OF A BYE DUAL HAS NO RESULT TO CLEAR. A double walkover in Main round 1 of a CURTIS draw, propagated, sends a
 * BYE on to the Play Off seat, and the Play Off dual is a BYE: so is each of its lines, read in context. A clear
 * (`TO_BE_PLAYED`) of one of those lines was accepted and rewrote the dual and every line `TO_BE_PLAYED` beside the BYE.
 * The clear is now the clear of a BYE (`clearsABye`): the call succeeds, the dual and its lines stay the BYE they are,
 * and a schedule the call carries is still applied.
 */
const CLEAR = { matchUpStatus: TO_BE_PLAYED };

const all = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps;
const dual = (structureName: string, roundNumber: number, roundPosition: number): any =>
  all().find(
    (m: any) =>
      !m.collectionId &&
      m.structureName === structureName &&
      m.roundNumber === roundNumber &&
      m.roundPosition === roundPosition,
  );
const stored = (matchUpId: string) => tournamentEngine.findMatchUp({ drawId: 'd', matchUpId }).matchUp;
const drawRecord = () => JSON.stringify(tournamentEngine.getEvent({ drawId: 'd' }).drawDefinition);

function teamDraw() {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId: 'd',
        drawSize: 8,
        drawType: CURTIS_CONSOLATION,
        eventType: TEAM,
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
      },
    ],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
}

function byeDual() {
  teamDraw();
  const result = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: dual('Main', 1, 2).matchUpId,
    propagateExitStatus: true,
    drawId: 'd',
  });
  expect(result.success).toEqual(true);
  const playOff = dual('Play Off', 1, 1);
  // CONTROL: the Play Off dual is a BYE, and so is each of its lines
  expect(playOff.sides.some((side: any) => side.bye)).toEqual(true);
  expect(playOff.matchUpStatus).toEqual(BYE);
  expect(playOff.tieMatchUps.length).toBeGreaterThan(1);
  expect(playOff.tieMatchUps.every((line: any) => line.matchUpStatus === BYE)).toEqual(true);
  return playOff;
}

describe('a clear of a line of a BYE dual', () => {
  it('succeeds, and the dual and all its lines stay BYE', () => {
    const playOff = byeDual();
    const before = drawRecord();
    const whole = vi.spyOn(recording, 'recordWholeCall');
    for (const line of playOff.tieMatchUps) {
      const result = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: line.matchUpId, outcome: CLEAR });
      expect(result.success).toEqual(true);
      const after = dual('Play Off', 1, 1);
      expect(after.matchUpStatus).toEqual(BYE);
      expect(stored(playOff.matchUpId).matchUpStatus).toEqual(BYE);
      expect(after.tieMatchUps.map((l: any) => l.matchUpStatus)).toEqual(after.tieMatchUps.map(() => BYE));
    }
    expect(whole).not.toHaveBeenCalled();
    whole.mockRestore();
    expect(drawRecord()).toEqual(before);
  });

  it('still applies the schedule it carries', () => {
    const playOff = byeDual();
    const line = playOff.tieMatchUps[0];
    // a date within the tournament: mocksEngine dates it from today, so a literal date is refused once it has passed
    const { startDate } = tournamentEngine.getTournament().tournamentRecord;
    const whole = vi.spyOn(recording, 'recordWholeCall');
    const result = tournamentEngine.setMatchUpStatus({
      schedule: { scheduledDate: startDate },
      matchUpId: line.matchUpId,
      outcome: CLEAR,
      drawId: 'd',
    });
    expect(result.success).toEqual(true);
    const after = dual('Play Off', 1, 1);
    expect(after.matchUpStatus).toEqual(BYE);
    expect(after.tieMatchUps.every((l: any) => l.matchUpStatus === BYE)).toEqual(true);
    const { matchUp } = tournamentEngine.findMatchUp({ drawId: 'd', matchUpId: line.matchUpId, inContext: true });
    expect(whole).not.toHaveBeenCalled();
    whole.mockRestore();
    expect(matchUp.schedule?.scheduledDate).toEqual(startDate);
  });

  it('a clear of a line of a dual that is not a BYE still clears it', () => {
    teamDraw();
    const first = dual('Main', 1, 1);
    const lineId = first.tieMatchUps[1].matchUpId;
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: lineId, outcome }).success).toEqual(true);
    let line = dual('Main', 1, 1).tieMatchUps.find((l: any) => l.matchUpId === lineId);
    expect([line.matchUpStatus, line.winningSide]).toEqual([COMPLETED, 1]);

    const result = tournamentEngine.setMatchUpStatus({
      outcome: { ...CLEAR, score: { scoreStringSide1: '', scoreStringSide2: '' } },
      matchUpId: lineId,
      drawId: 'd',
    });
    expect(result.success).toEqual(true);
    line = dual('Main', 1, 1).tieMatchUps.find((l: any) => l.matchUpId === lineId);
    expect([line.matchUpStatus, line.winningSide, line.score?.scoreStringSide1 || '']).toEqual([
      TO_BE_PLAYED,
      undefined,
      '',
    ]);
  });
});
