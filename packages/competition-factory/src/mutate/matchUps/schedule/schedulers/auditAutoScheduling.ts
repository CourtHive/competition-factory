import { addTournamentTimeItem } from '@Mutate/timeItems/addTimeItem';
import { addNotice, hasTopic } from '@Global/state/globalState';

// constants and types
import { AUTO_SCHEDULING_AUDIT } from '@Constants/auditConstants';
import type { TournamentRecords } from '@Types/factoryTypes';
import { AUDIT } from '@Constants/topicConstants';

/** members counted by date: each date's entry counts its length */
type CountedByDate = Record<string, { length?: number } | null | undefined> | null;

type AutoSchedulingAudit = {
  /** venues and rounds are optional in a profile */
  schedulingProfile?: { scheduleDate?: string; venues?: { venueId?: string; rounds?: unknown[] }[] }[];
  scheduledDates?: string[];
  noTimeMatchUpIds?: CountedByDate;
  scheduledMatchUpIds?: CountedByDate;
  overLimitMatchUpIds?: CountedByDate;
  requestConflicts?: CountedByDate;
  eventDateSkippedMatchUpIds?: CountedByDate;
  timeStamp?: number;
};

type AuditAutoSchedulingArgs = {
  /** announced as it is given; its counts are kept as a time item */
  autoSchedulingAudit: AutoSchedulingAudit;
  tournamentRecords: TournamentRecords;
};

export function auditAutoScheduling({ autoSchedulingAudit, tournamentRecords }: AuditAutoSchedulingArgs) {
  addNotice({ topic: AUDIT, payload: autoSchedulingAudit });

  const getCount = (obj?: CountedByDate) => {
    if (!obj) return 0;
    const values = Object.values(obj);
    return values.reduce((count, value) => count + (value?.length || 0), 0);
  };

  // venues and rounds are optional in a profile: a date or venue without them counts no rounds
  const profileRoundsCount = (autoSchedulingAudit?.schedulingProfile ?? []).reduce(
    (count: number, dateProfile) =>
      count + (dateProfile?.venues ?? []).reduce((vc: number, venue) => vc + (venue?.rounds?.length ?? 0), 0),
    0,
  );

  const itemValue = {
    scheduledDatesCount: autoSchedulingAudit.scheduledDates?.length,
    noTimeMatchUpIdsCount: getCount(autoSchedulingAudit?.noTimeMatchUpIds),
    scheduledMatchUpIdsCount: getCount(autoSchedulingAudit?.scheduledMatchUpIds),
    overLimitMatchUpIdsCount: getCount(autoSchedulingAudit?.overLimitMatchUpIds),
    requestConflictsCount: getCount(autoSchedulingAudit?.requestConflicts),
    profileRoundsCount,
    // only when a matchUp was skipped for its event's dates, so an audit without one keeps its shape
    ...(getCount(autoSchedulingAudit?.eventDateSkippedMatchUpIds)
      ? { eventDateSkippedMatchUpIdsCount: getCount(autoSchedulingAudit.eventDateSkippedMatchUpIds) }
      : {}),
  };
  const timeItem = {
    itemType: AUTO_SCHEDULING_AUDIT,
    itemValue,
  };

  for (const tournamentRecord of Object.values(tournamentRecords)) {
    const tournamentId: string = tournamentRecord.tournamentId;
    if (hasTopic(AUDIT)) {
      addNotice({
        payload: { type: AUTO_SCHEDULING_AUDIT, tournamentId, detail: itemValue },
        topic: AUDIT,
      });
    } else {
      addTournamentTimeItem({ tournamentRecord, timeItem });
    }
  }
}
