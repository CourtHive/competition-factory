import { CONSOLATION_RESERVATION_MISMATCH, getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { positionAssignmentsOf, matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { checkMergeConsistency } from '@Query/participants/individualMerge/integrity';
import { getEventInconsistencies } from '@Query/event/getEventInconsistencies';
import * as reservations from '@Query/drawDefinition/consolationReservations';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it, vi } from 'vitest';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { IndividualMergeBlocker } from '@Types/individualParticipantMerge';
import type { DrawDefinition, Tournament } from '@Types/tournamentTypes';
import { WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * CONSOLATION_RESERVATION_MISMATCH: `getDrawInconsistencies` REPORTS a `FIRST_MATCHUP` reservation the stored draw has
 * wrong, using the settle pass's own detector. The engine settles the seat on every write, so the finding is made only
 * of a record the engine did not write; here that is an engine-built draw edited by hand afterwards.
 */

const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const played = { winningSide: 1, scoreString: '6-1 6-1' };

function generate(drawSize = 8, drawType = FIRST_MATCH_LOSER_CONSOLATION) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize, drawType, idPrefix: 'm' }],
    setState: true,
  });
  const drawId = tournamentRecord.events?.[0]?.drawDefinitions?.[0]?.drawId;
  if (!drawId) throw new Error('draw not generated');
  return { drawId };
}

const drawMatchUps = (drawId: string) => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const at = (drawId: string, coordinate: string) => drawMatchUps(drawId).find((matchUp) => key(matchUp) === coordinate);

function score(drawId: string, coordinate: string, outcome: any) {
  const matchUp = at(drawId, coordinate);
  const result = tournamentEngine.setMatchUpStatus({
    outcome: mocksEngine.generateOutcomeFromScoreString(outcome).outcome,
    matchUpId: matchUp.matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);
}

function walkover(drawId: string, coordinate: string) {
  const matchUp = at(drawId, coordinate);
  const result = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    matchUpId: matchUp.matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);
}

const stored = (drawId: string): DrawDefinition => makeDeepCopy(tournamentEngine.getEvent({ drawId }).drawDefinition);
const findingsOf = (drawDefinition: DrawDefinition) =>
  (getDrawInconsistencies({ drawDefinition }).inconsistencies ?? []).filter(
    (finding) => finding.issueType === CONSOLATION_RESERVATION_MISMATCH,
  );

/** Main|1|1 and Main|1|2 played: Main|2|1's loser cannot enter, so its fed seat is reserved */
function reservedDraw() {
  const { drawId } = generate();
  score(drawId, 'Main|1|1', played);
  score(drawId, 'Main|1|2', played);
  const drawDefinition = stored(drawId);
  const consolation = drawDefinition.structures?.find((structure) => structure.structureName === 'Consolation');
  const reservation = positionAssignmentsOf(consolation)?.find((assignment) => assignment.byeFromPropagation);
  expect(reservation?.bye).toEqual(true);
  return { drawId, drawDefinition, consolation, reservation, feeding: at(drawId, 'Main|2|1') };
}

/** the stored draw with Main|1|1 turned into an unscored WALKOVER by hand: the reservation is no longer owed */
function withStaleReservation(drawDefinition: DrawDefinition, drawId: string) {
  const edited = makeDeepCopy(drawDefinition);
  const main = edited.structures?.find((structure) => structure.structureName === 'Main');
  const matchUpId = at(drawId, 'Main|1|1').matchUpId;
  const matchUp = matchUpsOf(main)?.find((candidate) => candidate.matchUpId === matchUpId);
  if (!matchUp) throw new Error('Main|1|1 not found');
  matchUp.matchUpStatus = WALKOVER;
  matchUp.score = {};
  return edited;
}

/** the stored draw with the reservation BYE removed by hand: the reservation is owed and missing */
function withMissingReservation(drawDefinition: DrawDefinition) {
  const edited = makeDeepCopy(drawDefinition);
  const consolation = edited.structures?.find((structure) => structure.structureName === 'Consolation');
  const reservation = positionAssignmentsOf(consolation)?.find((assignment) => assignment.byeFromPropagation);
  if (!reservation) throw new Error('reservation not found');
  delete reservation.bye;
  delete reservation.byeFromPropagation;
  return edited;
}

describe('reported', () => {
  it('a reservation BYE that is no longer owed', () => {
    const { drawId, drawDefinition, consolation, reservation, feeding } = reservedDraw();
    expect(findingsOf(drawDefinition)).toEqual([]);

    const findings = findingsOf(withStaleReservation(drawDefinition, drawId));
    expect(findings).toEqual([
      expect.objectContaining({
        issueType: CONSOLATION_RESERVATION_MISMATCH,
        targetStructureId: consolation?.structureId,
        targetDrawPosition: reservation?.drawPosition,
        structureId: feeding.structureId,
        matchUpId: feeding.matchUpId,
        severity: 'warning',
        expected: 'OPEN',
        scope: 'DRAW',
        drawId,
      }),
    ]);
    expect(findings[0].targetMatchUpId).toBeDefined();
    expect(findings[0].fingerprint).toBeDefined();
  });

  it('a reservation BYE that is owed and missing', () => {
    const { drawDefinition, consolation, reservation, feeding } = reservedDraw();
    expect(findingsOf(withMissingReservation(drawDefinition))).toEqual([
      expect.objectContaining({
        targetStructureId: consolation?.structureId,
        targetDrawPosition: reservation?.drawPosition,
        matchUpId: feeding.matchUpId,
        severity: 'warning',
        expected: 'BYE',
      }),
    ]);
  });

  it('reports nothing it would not repair: the engine settles a hand-edited draw at its next write', () => {
    const { drawId, drawDefinition } = reservedDraw();
    const edited = withMissingReservation(drawDefinition);
    expect(findingsOf(edited)).toHaveLength(1);

    const tournamentRecord: Tournament = makeDeepCopy(tournamentEngine.getTournament().tournamentRecord);
    const event = tournamentRecord.events?.[0];
    if (!event?.drawDefinitions) throw new Error('event not found');
    event.drawDefinitions[0] = edited;
    tournamentEngine.setState(tournamentRecord);
    // the scan repairs nothing: the stored record still carries the finding
    expect(findingsOf(stored(drawId))).toHaveLength(1);

    const recorder = vi.spyOn(recording, 'recordWholeCall');
    score(drawId, 'Main|1|3', played);
    expect(findingsOf(stored(drawId))).toEqual([]);
    expect(recorder).not.toHaveBeenCalled();
    recorder.mockRestore();
  });
});

describe('not reported', () => {
  it('draws the engine wrote, through corrections that withdraw and restore a reservation', () => {
    const { drawId } = generate(16);
    const steps: [string, any][] = [
      ['Main|1|1', played],
      ['Main|1|2', played],
      ['Main|1|3', played],
      ['Main|1|4', { winningSide: 2, scoreString: '6-3 6-4' }],
      ['Main|1|1', undefined], // walkover correction withdraws Main|2|1's reservation
      ['Main|1|1', played], // and the scored win restores it
      ['Main|1|5', played],
      ['Main|2|1', played],
      ['Main|1|6', undefined],
      ['Main|1|7', played],
      ['Main|1|8', played],
      ['Main|2|2', played],
    ];
    const reservationCounts: number[] = [];
    for (const [coordinate, outcome] of steps) {
      if (outcome) score(drawId, coordinate, outcome);
      else walkover(drawId, coordinate);
      const drawDefinition = stored(drawId);
      expect(findingsOf(drawDefinition)).toEqual([]);
      reservationCounts.push(
        (drawDefinition.structures ?? [])
          .flatMap((structure) => positionAssignmentsOf(structure) ?? [])
          .filter((assignment) => assignment.byeFromPropagation).length,
      );
    }
    // the sequence does place, withdraw and restore reservations: the scan is asked of each of those states
    expect(reservationCounts.slice(0, 6)).toEqual([0, 1, 1, 2, 1, 2]);
  });

  it('draws with no FIRST_MATCHUP link, which do no work for it', () => {
    const { drawId } = generate(8, SINGLE_ELIMINATION);
    score(drawId, 'Main|1|1', played);
    score(drawId, 'Main|1|2', played);
    const spy = vi.spyOn(reservations, 'findReservationSeats');
    expect(getDrawInconsistencies({ drawDefinition: stored(drawId) }).valid).toEqual(true);
    expect(spy).not.toHaveBeenCalled();

    // and an FMLC draw does ask it
    const { drawDefinition } = reservedDraw();
    getDrawInconsistencies({ drawDefinition });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

/**
 * THE CALLERS READ A DRAW CARRYING ONE AS THEY DID BEFORE. Within the engine the scan is consumed by
 * `getEventInconsistencies` / `getTournamentInconsistencies` (fan-out: they collect the findings and derive `valid` from
 * ERROR findings alone) and by the individual-merge plan's `checkMergeConsistency`, which blocks only on an ERROR
 * finding the merge introduces. "Before" is the scan with the detector answering nothing, as it did before the kind
 * existed; each consumer must give the same answer with it.
 */
describe('existing consumers', () => {
  const withoutNewKind = (findings: any[] = []) =>
    findings.filter((finding) => finding.issueType !== CONSOLATION_RESERVATION_MISMATCH);
  function beforeTheKind<T>(read: () => T): T {
    const spy = vi.spyOn(reservations, 'findReservationSeats').mockReturnValue([]);
    try {
      return read();
    } finally {
      spy.mockRestore();
    }
  }
  function recordWith(drawDefinition: DrawDefinition): Tournament {
    const tournamentRecord: Tournament = makeDeepCopy(tournamentEngine.getTournament().tournamentRecord);
    const event = tournamentRecord.events?.[0];
    if (!event?.drawDefinitions) throw new Error('event not found');
    event.drawDefinitions[0] = makeDeepCopy(drawDefinition);
    return tournamentRecord;
  }

  it.each([
    ['stale', (drawDefinition: DrawDefinition, drawId: string) => withStaleReservation(drawDefinition, drawId)],
    ['missing', (drawDefinition: DrawDefinition) => withMissingReservation(drawDefinition)],
  ])('a draw with a %s reservation gets the same answer from every consumer', (_, edit) => {
    const { drawId, drawDefinition } = reservedDraw();
    const edited = edit(drawDefinition, drawId);

    const after = getDrawInconsistencies({ drawDefinition: edited });
    const before = beforeTheKind(() => getDrawInconsistencies({ drawDefinition: edited }));
    expect(after.inconsistencies?.length).toBeGreaterThan(withoutNewKind(after.inconsistencies).length);
    expect(after.valid).toEqual(before.valid);
    expect(withoutNewKind(after.inconsistencies)).toEqual(before.inconsistencies);

    const tournamentRecord = recordWith(edited);
    const event: any = tournamentRecord.events?.[0];
    const eventAfter = getEventInconsistencies({ event, tournamentRecord });
    const eventBefore = beforeTheKind(() => getEventInconsistencies({ event, tournamentRecord }));
    expect(eventAfter.valid).toEqual(eventBefore.valid);
    expect(withoutNewKind(eventAfter.inconsistencies)).toEqual(eventBefore.inconsistencies);

    // the merge gate, over a record that gains the finding (clean -> edited) and one that keeps it (edited -> edited)
    for (const from of [recordWith(drawDefinition), recordWith(edited)]) {
      const blockersAfter: IndividualMergeBlocker[] = [];
      checkMergeConsistency(from, tournamentRecord, 'source', 'target', blockersAfter);
      const blockersBefore: IndividualMergeBlocker[] = [];
      beforeTheKind(() => checkMergeConsistency(from, tournamentRecord, 'source', 'target', blockersBefore));
      expect(blockersAfter).toEqual(blockersBefore);
    }
  });
});
