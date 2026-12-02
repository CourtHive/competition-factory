import { getGridBookings } from '@Helpers/scheduling/getGridBookings';
import { generateRange } from '@Tools/arrays';

// constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import type { Availability } from '@Types/tournamentTypes';
import type { ScheduleGridCell } from '@Types/viewTypes';

/** a matchUp the grid places: in the row of its `schedule.courtOrder` */
export type CourtGridMatchUp = { schedule?: { courtOrder?: number } };

/** a court column of the grid: the matchUps on the court, and the availability its grid bookings live in */
export type CourtGridCourt<M extends CourtGridMatchUp = CourtGridMatchUp> = {
  courtId: string;
  venueId?: string;
  matchUps: M[];
  dateAvailability?: Availability[];
};

/** a row of the grid: `rowId`, and per court `${courtPrefix}${courtIndex}`, its matchUp or an empty cell */
export type CourtGridRow<M extends CourtGridMatchUp = CourtGridMatchUp> = {
  rowId: string;
  [cellKey: string]: string | M | ScheduleGridCell;
};

type CourtGridRowsArgs<M extends CourtGridMatchUp> = {
  courtPrefix?: string;
  /** the fewest rows to build; the grid also reaches the highest courtOrder */
  minRowsCount?: number;
  /** refused when not an array */
  courtsData?: CourtGridCourt<M>[];
  /** when given, rows blocked by a grid booking on this date are marked `isBlocked` */
  scheduledDate?: string;
};

export function courtGridRows<M extends CourtGridMatchUp>({
  courtPrefix = 'C|',
  minRowsCount,
  courtsData,
  scheduledDate,
}: CourtGridRowsArgs<M>): { error?: ErrorType; courtPrefix?: string; rows?: CourtGridRow<M>[] } {
  if (!Array.isArray(courtsData)) return { error: INVALID_VALUES };
  const maxCourtOrder = courtsData?.reduce((order, court) => {
    const matchUps = court.matchUps ?? [];
    const courtOrder = Math.max(0, ...matchUps.map((m) => m.schedule?.courtOrder || 0));
    return Math.max(courtOrder, order);
  }, 1);

  const rowsCount = Math.max(minRowsCount || 0, maxCourtOrder);

  const rowBuilder: { matchUps: (M | ScheduleGridCell)[] }[] = generateRange(0, rowsCount).map((rowIndex) => ({
    matchUps: generateRange(0, courtsData.length).map((courtIndex) => {
      const courtInfo = courtsData[courtIndex];
      const { courtId, venueId } = courtInfo;

      // Check if this row is blocked by a grid booking
      if (scheduledDate) {
        const { gridBookings } = getGridBookings({
          court: courtInfo, // courtInfo IS the court object
          date: scheduledDate,
        });

        if (gridBookings.has(rowIndex + 1)) {
          const booking = gridBookings.get(rowIndex + 1);
          return {
            schedule: { courtOrder: rowIndex + 1, venueId, courtId },
            isBlocked: true,
            booking, // Include booking info for display
          };
        }
      }

      return {
        schedule: {
          courtOrder: rowIndex + 1,
          venueId,
          courtId,
        },
      };
    }),
  }));

  courtsData.forEach((courtInfo, i) => {
    for (const matchUp of courtInfo.matchUps) {
      const courtOrder = matchUp.schedule?.courtOrder;
      if (courtOrder) {
        rowBuilder[courtOrder - 1].matchUps[i] = matchUp;
      }
    }
  });

  return {
    courtPrefix,
    rows: rowBuilder.map((row, i) =>
      Object.assign(
        { rowId: `rowId-${i + 1}` },
        ...row.matchUps.map((matchUp, i) => ({
          [`${courtPrefix}${i}`]: matchUp,
        })),
      ),
    ),
  };
}
