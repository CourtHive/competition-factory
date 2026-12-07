import { planCourtAssignmentRemoval } from '@Mutate/matchUps/schedule/removeCourtAssignment';
import { checkAndUpdateSchedulingProfile } from '@Mutate/tournaments/schedulingProfile';
import { allCompetitionMatchUps } from '@Query/matchUps/getAllCompetitionMatchUps';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { deletionMessage } from '@Mutate/venues/deletionMessage';
import { addNotice } from '@Global/state/globalState';
import { pruneVenueTransits } from './venueTransits';

// constants and types
import { POLICY_TYPE_SCHEDULING } from '@Constants/policyConstants';
import { Tournament, Venue } from '@Types/tournamentTypes';
import { DELETE_VENUE } from '@Constants/topicConstants';
import { TournamentRecords } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ErrorType,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VENUE_ID,
} from '@Constants/errorConditionConstants';

type DeleteVenueArgs = {
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  venueId: string;
  force?: boolean;
};

export function deleteVenue(params: DeleteVenueArgs): {
  success?: boolean;
  error?: ErrorType;
} {
  const plan = planVenueDeletion(params);
  if ('error' in plan) return plan;
  plan.commit();
  return { ...SUCCESS };
}

/**
 * Decides whether a venue can be deleted, and plans every court assignment it removes, without writing anything: the
 * commit removes them, deletes the venue from every record and updates the scheduling profile. Each scheduled matchUp
 * is resolved in its own record, so a venue shared by linked tournaments is not refused after the first record's
 * matchUps had been unscheduled.
 */
function planVenueDeletion(params: DeleteVenueArgs): { error: ErrorType; info?: string } | { commit: () => void } {
  if (typeof params?.venueId !== 'string') return { error: MISSING_VENUE_ID };

  const { tournamentRecord, venueId, force } = params;

  const tournamentRecords =
    params.tournamentRecords ??
    (tournamentRecord && {
      [tournamentRecord.tournamentId]: tournamentRecord,
    }) ??
    {};

  if (!Object.keys(tournamentRecords).length) return { error: MISSING_TOURNAMENT_RECORD };

  const contextFilters = { venueIds: [venueId] };
  const matchUpsToUnschedule =
    allCompetitionMatchUps({
      tournamentRecords,
      contextFilters,
    }).matchUps ?? [];

  const appliedPolicies = getAppliedPolicies({
    tournamentRecord,
  })?.appliedPolicies;

  const allowModificationWhenMatchUpsScheduled =
    force ?? appliedPolicies?.[POLICY_TYPE_SCHEDULING]?.allowModificationWhenMatchUpsScheduled?.venues;

  if (matchUpsToUnschedule.length && !allowModificationWhenMatchUpsScheduled) {
    return deletionMessage({ matchUpsCount: matchUpsToUnschedule.length });
  }

  const removals: (() => void)[] = [];
  for (const matchUp of matchUpsToUnschedule) {
    const plan = planCourtAssignmentRemoval({
      tournamentRecord: tournamentRecords[matchUp.tournamentId],
      matchUpId: matchUp.matchUpId,
      drawId: matchUp.drawId,
    });
    if ('error' in plan) return plan;
    removals.push(plan.commit);
  }

  const commit = () => {
    for (const removal of removals) removal();
    for (const tournamentRecord of Object.values(tournamentRecords)) {
      let deleted;
      tournamentRecord.venues = (tournamentRecord.venues ?? []).filter((venue: Venue | undefined) => {
        if (venue?.venueId !== venueId) return true;
        deleted = true;
        return false;
      });
      if (deleted) {
        // the transit pairs naming it go with it, in this record only: a linked peer's own pairs are its own
        pruneVenueTransits({ tournamentRecord, venueId });
        addNotice({
          payload: { venueId, tournamentId: tournamentRecord.tournamentId },
          topic: DELETE_VENUE,
          key: venueId,
        });
      }
    }
    checkAndUpdateSchedulingProfile({ tournamentRecords });
  };

  return { commit };
}

export function deleteVenues({
  tournamentRecord,
  venueIds,
  force,
}: {
  tournamentRecord?: Tournament;
  venueIds?: string[];
  force?: boolean;
}) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!Array.isArray(venueIds)) return { error: INVALID_VALUES };

  // every venue is checked before any is deleted: a later venue refused for its scheduled matchUps would otherwise
  // leave the earlier venues deleted
  const commits: (() => void)[] = [];
  for (const { venueId } of tournamentRecord.venues ?? []) {
    if (!venueIds.includes(venueId)) continue;
    const plan = planVenueDeletion({ tournamentRecord, venueId, force });
    if ('error' in plan) return plan;
    commits.push(plan.commit);
  }
  for (const commit of commits) commit();

  return { ...SUCCESS };
}
