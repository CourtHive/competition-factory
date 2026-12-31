import { DRAW_ID, enter, expectRefused, matchUpAt, matchUps, newDraw, record, storedAt } from './callExamples';
import { afterEach, describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { COMPLETED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

/**
 * Records written by an earlier major version. They can be loaded and read. A result is written to them only when the
 * caller says so, and what is written then is in the form used today.
 */

afterEach(() => tournamentEngine.reset());

const first = { roundNumber: 1, roundPosition: 1 };
const second = { roundNumber: 1, roundPosition: 2 };
const semifinal = { roundNumber: 2, roundPosition: 1 };
const fourth = { roundNumber: 1, roundPosition: 4 };

/**
 * An eight draw as an earlier major version stored it: the record of an exit carried into a matchUp is keyed by side
 * number. No call of this version writes that form, so it is put into the stored data before the record is loaded.
 */
function earlierRecord(where: { roundNumber: number; roundPosition: number }) {
  newDraw();
  const loaded = record();
  const source = matchUpAt(fourth).matchUpId;
  const { matchUpId } = matchUpAt(where);
  const kept = loaded.events[0].drawDefinitions[0].structures[0].matchUps.find((m: any) => m.matchUpId === matchUpId);
  kept.sideExitProvenance = { 1: { sourceMatchUpId: source, previousMatchUpStatus: COMPLETED } };
  tournamentEngine.reset();
  tournamentEngine.setState(loaded);
  return { walkover: { matchUpStatus: WALKOVER, winningSide: 1 } };
}

describe('a record written by an earlier major version', () => {
  it.each([
    ['the matchUp itself', first],
    ['the matchUp its winner goes to', semifinal],
  ])('can be read when %s holds a carried exit in the earlier form', (_, where) => {
    earlierRecord(where);
    expect(matchUps()).toHaveLength(7);
    expect(matchUpAt(where).sideExitProvenance).toBeDefined();
    expect(tournamentEngine.getEventData({ drawId: DRAW_ID }).error).toBeUndefined();
    expect(tournamentEngine.getParticipants({ withMatchUps: true }).participants).toHaveLength(8);
  });

  it.each([
    ['the matchUp itself', first],
    ['the matchUp its winner goes to', semifinal],
  ])('takes no result while %s holds a carried exit in the earlier form', (_, where) => {
    const { walkover } = earlierRecord(where);
    const { matchUpId } = matchUpAt(first);
    expectRefused(
      () => tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome: walkover }),
      INVALID_VALUES,
    );
  });

  it.each([
    ['the matchUp itself', first],
    ['the matchUp its winner goes to', semifinal],
  ])('takes the result when the caller insists, and leaves only the form used today on %s', (_, where) => {
    const { walkover } = earlierRecord(where);
    enter(first, walkover, { force: true });
    expect(storedAt(first)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    const keys = Object.keys(storedAt(where).sideExitProvenance ?? {});
    expect(keys).not.toContain('1');
    expect(keys).not.toContain('2');
    // another matchUp of the same draw is left as it was
    expect(storedAt(second)).not.toHaveProperty('sideExitProvenance');
  });
});

describe('a carried exit is recorded on the matchUp it was carried into', () => {
  it('stores where the exit came from beside the side that received it', () => {
    newDraw({ drawType: FIRST_MATCH_LOSER_CONSOLATION });
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
    const source = matchUpAt(first).matchUpId;
    const receivers = matchUps()
      .map((matchUp) => storedAt({ ...matchUp }))
      .filter((kept) => kept.sideExitProvenance && kept.matchUpId !== source);
    expect(receivers).toHaveLength(1);
    const [receiver] = receivers;
    expect(matchUpAt({ ...matchUps().find((m) => m.matchUpId === receiver.matchUpId) }).structureName).not.toEqual(
      matchUpAt(first).structureName,
    );
    expect(receiver.matchUpStatus).toEqual(WALKOVER);
    const receipts: any[] = Object.values(receiver.sideExitProvenance);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ sourceMatchUpId: source, matchUpStatus: WALKOVER });
  });

  it('stores no such record when the exit is not carried', () => {
    newDraw({ drawType: FIRST_MATCH_LOSER_CONSOLATION });
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: false });
    const source = matchUpAt(first).matchUpId;
    const receivers = matchUps()
      .map((matchUp) => storedAt({ ...matchUp }))
      .filter((kept) => kept.sideExitProvenance && kept.matchUpId !== source);
    expect(receivers).toEqual([]);
  });
});
