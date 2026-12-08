import { getCourtDateAvailability } from '@Helpers/scheduling/getCourtDateAvailability';
import { timeStringMinutes } from '@Tools/dateTime';
import { Availability, Court } from '@Types/tournamentTypes';

type GetTimeBoundaryArgs = {
  scheduleDate: string;
  startTime?: boolean;
  endTime?: boolean;
  courts: (Court & Pick<Availability, 'startTime' | 'endTime'>)[];
};
export function getDateTimeBoundary({ scheduleDate, startTime, endTime, courts }: GetTimeBoundaryArgs) {
  const accessor = (startTime && 'startTime') || (endTime && 'endTime') || undefined;
  return courts.reduce<string | undefined>((boundaryTime, court) => {
    const dateAvailability = getCourtDateAvailability({
      date: scheduleDate,
      court,
    });

    const comparisonTime = accessor && (dateAvailability?.[accessor] || court[accessor]);

    return comparisonTime &&
      (!boundaryTime ||
        (startTime && timeStringMinutes(comparisonTime) < timeStringMinutes(boundaryTime)) ||
        (endTime && timeStringMinutes(comparisonTime) > timeStringMinutes(boundaryTime)))
      ? comparisonTime
      : boundaryTime;
  }, undefined);
}

export function getCourtsTimeBoundary({ startTime, endTime, courts }: Omit<GetTimeBoundaryArgs, 'scheduleDate'>) {
  return courts.reduce<string | undefined>((boundaryTime, court) => {
    const comparisonTime = getCourtTimeBoundary({ startTime, endTime, court });
    return comparisonTime &&
      (!boundaryTime ||
        (startTime && timeStringMinutes(comparisonTime) < timeStringMinutes(boundaryTime)) ||
        (endTime && timeStringMinutes(comparisonTime) > timeStringMinutes(boundaryTime)))
      ? comparisonTime
      : boundaryTime;
  }, undefined);
}

export function getCourtTimeBoundary({
  startTime,
  endTime,
  court,
}: Pick<GetTimeBoundaryArgs, 'startTime' | 'endTime'> & { court: Court }) {
  const accessor = (startTime && 'startTime') || (endTime && 'endTime') || undefined;
  return court.dateAvailability?.reduce<string | undefined>((boundary, availability) => {
    const candidate = availability?.[accessor!];

    if (!candidate) return boundary;
    if (!boundary) return candidate;

    // the opening boundary is the earliest opening, the closing boundary the latest closing
    if (startTime) {
      if (timeStringMinutes(candidate) < timeStringMinutes(boundary)) boundary = candidate;
    } else if (timeStringMinutes(candidate) > timeStringMinutes(boundary)) {
      boundary = candidate;
    }

    return boundary;
  }, undefined);
}
