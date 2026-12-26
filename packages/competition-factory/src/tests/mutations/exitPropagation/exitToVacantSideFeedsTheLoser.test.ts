import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, vi } from 'vitest';

// constants
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * **An exit recorded against the vacant side waits for its arrival, then feeds its lone occupant on, whichever side
 * that occupant is on.**
 *
 * Census seed 9000522 (COMPASS 16/11): `East|2|3` holds a lone occupant on side 2, advanced there by a first-round BYE,
 * while side 1 waits on an unplayed `East|1|5`. A WALKOVER or DEFAULTED recorded there names the occupant as the one
 * who exited, but the side that would win it is empty, so the matchUp stays pending: its status is the exit, it has no
 * winningSide, and the occupant is not sent to North yet. When the feeder is played, its winner arrives on the vacant
 * side, wins the matchUp, and the occupant goes on to North as its loser.
 *
 * The loser's position is read by side, not by array index: with one position present the array is compacted, so
 * index 0 is the occupant whatever side they are on (`processDrawPositionDirecting`, `removeDirectedParticipants`).
 * Every second-round East matchUp with ONE occupant is played, at both exit statuses, so occupants on side 1 and on
 * side 2 are both covered. Clearing the pending exit, and clearing the arrival's feeder after it resolves, are asserted
 * too.
 */
const drawId = 'vacant-winner';
const generate = () => {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: COMPASS, drawSize: 16, participantsCount: 11, drawId }],
    nonRandom: 9000522,
    setState: true,
  });
};

const getMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
const north = () => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures.find((s: any) => s.structureName === 'North');
  return structure.positionAssignments.map((a: any) => a.participantId).filter(Boolean);
};
const inconsistencies = () => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return getDrawInconsistencies({ drawDefinition }).inconsistencies?.map((i: any) => i.issueType) ?? [];
};

type Cell = { roundPosition: number; occupiedSide: number; matchUpStatus: string };

generate();
const CELLS: Cell[] = getMatchUps()
  .filter((m: any) => m.structureName === 'East' && m.roundNumber === 2)
  .filter((m: any) => m.sides.filter((side: any) => side.participantId).length === 1)
  .flatMap((m: any): Cell[] => {
    const occupiedSide = m.sides.find((side: any) => side.participantId).sideNumber;
    return [WALKOVER, DEFAULTED].map((matchUpStatus) => ({
      roundPosition: m.roundPosition,
      occupiedSide,
      matchUpStatus,
    }));
  });

it('the census draw holds lone occupants on BOTH sides of the second round', () => {
  const sides = new Set(CELLS.map((cell) => cell.occupiedSide));
  expect([...sides].sort((a, b) => a - b)).toEqual([1, 2]);
});

it.each(CELLS)(
  'East|2|$roundPosition, occupant on side $occupiedSide: $matchUpStatus to the vacant side waits, then feeds them to North',
  ({ roundPosition, occupiedSide, matchUpStatus }) => {
    generate();
    const target = getMatchUps().find(
      (m: any) => m.structureName === 'East' && m.roundNumber === 2 && m.roundPosition === roundPosition,
    );
    const occupantId = target.sides.find((side: any) => side.sideNumber === occupiedSide).participantId;

    const vacantSide = 3 - occupiedSide;
    const record = () =>
      tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus, winningSide: vacantSide },
        matchUpId: target.matchUpId,
        propagateExitStatus: true,
        drawId,
      });
    const current = () => getMatchUps().find((m: any) => m.matchUpId === target.matchUpId);

    // pending: the exit stands, nobody has won it, and the occupant stays until somebody arrives
    let result: any = record();
    expect(result.success).toEqual(true);
    expect(current().matchUpStatus).toEqual(matchUpStatus);
    expect(current().winningSide).toBeUndefined();
    expect(north()).not.toContain(occupantId);
    expect(inconsistencies()).toEqual([]);

    // cleared while pending: nothing was sent, so nothing comes back
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    try {
      result = tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
        matchUpId: target.matchUpId,
        drawId,
      });
      expect(recorder).not.toHaveBeenCalled();
    } finally {
      recorder.mockRestore();
    }
    expect(current().sideExitProvenance).toBeUndefined();
    expect(result.success).toEqual(true);
    expect(current().matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(north()).not.toContain(occupantId);
    expect(inconsistencies()).toEqual([]);

    // recorded again, then the vacant side's feeder is played: its winner arrives, wins, and the occupant goes on
    expect(record().success).toEqual(true);
    const feeder = getMatchUps().find(
      (m: any) =>
        m.winnerMatchUpId === target.matchUpId && !m.sides.some((side: any) => side.participantId === occupantId),
    );
    result = tournamentEngine.setMatchUpStatus({
      outcome: { winningSide: 1 },
      matchUpId: feeder.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    const arrivalId = getMatchUps()
      .find((m: any) => m.matchUpId === feeder.matchUpId)
      .sides.find((side: any) => side.sideNumber === 1).participantId;
    const resolved = current();
    expect(resolved.matchUpStatus).toEqual(matchUpStatus);
    expect(resolved.winningSide).toEqual(vacantSide);
    expect(resolved.sides.find((side: any) => side.sideNumber === vacantSide).participantId).toEqual(arrivalId);
    expect(north()).toContain(occupantId);
    expect(inconsistencies()).toEqual([]);
  },
);
