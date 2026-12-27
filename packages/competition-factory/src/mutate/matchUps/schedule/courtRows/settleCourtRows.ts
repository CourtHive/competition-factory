import { setMatchUpFirstClassOrTimeItem } from '@Mutate/timeItems/matchUps/setMatchUpFirstClassOrTimeItem';
import { readCourtRowPosition, takeCourtRowLedger, type CourtRowWrite } from './courtRowLedger';
import { getCapturedClock, getTournamentRecords } from '@Global/state/globalState';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getGridBookings } from '@Helpers/scheduling/getGridBookings';

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { COURT_ORDER } from '@Constants/timeItemConstants';

/** A matchUp an engine call wrote onto a held court row, moved to the first free row after it. */
export type CourtRowMove = { matchUpId: string; courtId: string; scheduledDate: string; from: number; to: number };

type Placed = {
  drawDefinition: DrawDefinition;
  written?: CourtRowWrite;
  matchUp: MatchUp;
  event: Event;
  order: number;
};

const dayKey = (scheduledDate: string, courtId: string) => `${scheduledDate}|${courtId}`;

function eachMatchUp(
  tournamentRecord: Tournament,
  visit: (matchUp: MatchUp, draw: DrawDefinition, event: Event) => void,
) {
  const walk = (structures: Structure[] | undefined, draw: DrawDefinition, event: Event) => {
    for (const structure of structures ?? []) {
      for (const matchUp of matchUpsOf(structure) ?? []) {
        visit(matchUp, draw, event);
        for (const tieMatchUp of matchUp.tieMatchUps ?? []) visit(tieMatchUp, draw, event);
      }
      walk(structuresOf(structure), draw, event);
    }
  };
  for (const event of tournamentRecord.events ?? []) {
    for (const drawDefinition of event.drawDefinitions ?? []) walk(drawDefinition.structures, drawDefinition, event);
  }
}

function findCourt(tournamentRecord: Tournament, courtId: string) {
  for (const venue of tournamentRecord.venues ?? []) {
    const court = venue.courts?.find((candidate) => candidate.courtId === courtId);
    if (court) return court;
  }
  return undefined;
}

const changed = (placed: Placed, scheduledDate: string, courtId: string) => {
  const before = placed.written?.before;
  return (
    !!before &&
    (before.scheduledDate !== scheduledDate || before.courtId !== courtId || before.courtOrder !== placed.order)
  );
};

/**
 * Who stays on a row that several matchUps hold, and who moves. Only a matchUp whose position this call wrote can move:
 * every holder the call did not move stays, even two that already shared the row (a clash already in the record is
 * left alone). When every holder was written in this call, the first written stays. Ties fall to the matchUpId, so
 * every engine that replays the same calls on the same records makes the same moves.
 */
function splitHolders(holders: Placed[], scheduledDate: string, courtId: string) {
  const stayed = holders.filter((placed) => !changed(placed, scheduledDate, courtId));
  const written = holders
    .filter((placed) => changed(placed, scheduledDate, courtId))
    .sort(
      (a, b) =>
        (a.written?.seq ?? -1) - (b.written?.seq ?? -1) || a.matchUp.matchUpId.localeCompare(b.matchUp.matchUpId),
    );
  if (stayed.length) return { stay: stayed, movers: written };
  const [first, ...movers] = written;
  return { stay: [first], movers };
}

type CourtDay = { scheduledDate: string; courtId: string; rows: Map<number, Placed[]> };

function settleCourtDay(tournamentRecord: Tournament, day: CourtDay, settleRows: Set<number>, moves: CourtRowMove[]) {
  const { scheduledDate, courtId, rows } = day;
  const court = findCourt(tournamentRecord, courtId);
  const booked = court ? getGridBookings({ court, date: scheduledDate }).gridBookings : new Map();
  const isFree = (row: number) => !rows.get(row)?.length && !booked.has(row);

  for (const row of [...settleRows].sort((a, b) => a - b)) {
    const holders = rows.get(row) ?? [];
    if (holders.length < 2) continue;
    const { stay, movers } = splitHolders(holders, scheduledDate, courtId);
    rows.set(row, stay);
    for (const mover of movers) {
      let to = row + 1;
      while (!isFree(to)) to += 1;
      rows.set(to, [mover]);
      setMatchUpFirstClassOrTimeItem({
        drawDefinition: mover.drawDefinition,
        matchUpId: mover.matchUp.matchUpId,
        workingMatchUp: mover.matchUp,
        attribute: 'courtOrder',
        removePriorValues: true,
        duplicateValues: false,
        itemType: COURT_ORDER,
        event: mover.event,
        tournamentRecord,
        value: to,
      });
      moves.push({ matchUpId: mover.matchUp.matchUpId, courtId, scheduledDate, from: row, to });
    }
  }
}

function settleTournament(tournamentRecord: Tournament, ledger: Map<string, CourtRowWrite>, moves: CourtRowMove[]) {
  const days = new Map<string, CourtDay>();
  const settle = new Map<string, Set<number>>(); // the rows a write in this call placed a matchUp on, by court day

  eachMatchUp(tournamentRecord, (matchUp, drawDefinition, event) => {
    const { scheduledDate, courtId, courtOrder } = readCourtRowPosition(matchUp);
    if (!scheduledDate || !courtId || !courtOrder) return;
    const key = dayKey(scheduledDate, courtId);
    let day = days.get(key);
    if (!day) {
      day = { scheduledDate, courtId, rows: new Map() };
      days.set(key, day);
    }
    const placed: Placed = {
      matchUp,
      drawDefinition,
      event,
      order: courtOrder,
      written: ledger.get(matchUp.matchUpId),
    };
    day.rows.set(courtOrder, [...(day.rows.get(courtOrder) ?? []), placed]);
    if (changed(placed, scheduledDate, courtId)) settle.set(key, (settle.get(key) ?? new Set()).add(courtOrder));
  });

  for (const key of [...settle.keys()].sort()) {
    const day = days.get(key);
    if (day) settleCourtDay(tournamentRecord, day, settle.get(key) as Set<number>, moves);
  }
}

/**
 * The end of an engine call: a matchUp the call placed on a court row (scheduledDate, courtId, courtOrder) that another
 * matchUp holds, or that a grid booking blocks, moves to the first free row after it. Only matchUps the call wrote move
 * (splitHolders); the rows of every draw on that court are read only to find a free one. Judged on the call's end
 * state, so writes that trade two matchUps' rows move nothing. Each move is written as a court order, with its notice,
 * before the call's subscribers are notified.
 */
export function settleCourtRows(): CourtRowMove[] {
  const ledger = takeCourtRowLedger();
  if (!ledger?.size) return [];
  const moves: CourtRowMove[] = [];
  const records = getTournamentRecords() ?? {};
  for (const tournamentId of Object.keys(records).sort()) {
    settleTournament(records[tournamentId], ledger, moves);
  }
  return moves;
}

/** Asked before an engine call captures its clock: true when this call is the outermost one, which settles. */
export function opensEngineCall(): boolean {
  return getCapturedClock() === undefined;
}

/** The outermost call's settle; a nested engine call leaves its writes to the call around it. */
export function settleEngineCall(outermost: boolean): CourtRowMove[] {
  return outermost ? settleCourtRows() : [];
}

/** A result with the court rows the call moved, when it moved any. */
export function withCourtRowMoves<T>(result: T, moves: CourtRowMove[]): T {
  if (!moves.length || !result || typeof result !== 'object') return result;
  return { ...result, courtRowMoves: moves };
}
