import { announceChangedAssignments, assignmentSnapshot } from './assignmentNotices';
import { getInContextMatchUp } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { getTopics } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import {
  deferInContextMatchUp,
  deferredQuery,
  liveNoticeEffects,
  outcomeWriterIdentity,
  resolveStructureId,
  withOutcomeWriterIdentity,
} from '@Mutate/notifications/drawNotifications';

// constants and types
import { UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';
import type { BuildViewArgs } from './types';

type OutcomeNoticeOwner = Pick<BuildViewArgs, 'drawDefinition' | 'event' | 'tournamentRecord'>;

export function noticeEvent({ drawDefinition, tournamentRecord, event }: OutcomeNoticeOwner) {
  return (
    event ??
    tournamentRecord?.events?.find((entry) =>
      entry.drawDefinitions?.some((draw) => draw.drawId === drawDefinition?.drawId),
    )
  );
}

export function deferResult(matchUpId: string, args: OutcomeNoticeOwner, effects = liveNoticeEffects) {
  const { tournamentRecord, drawDefinition } = args;
  if (outcomeWriterIdentity(drawDefinition)) return;
  deferInContextMatchUp(
    {
      inContextMatchUp: deferredQuery(getInContextMatchUp, { tournamentRecord, drawDefinition, matchUpId }),
      tournamentId: tournamentRecord?.tournamentId,
      structureId: resolveStructureId(drawDefinition, matchUpId),
      eventId: args.event?.eventId,
      drawId: drawDefinition?.drawId,
      matchUpId,
    },
    effects,
  );
}

export function resultValue({ matchUpStatus, winningSide, score, matchUpStatusCode, sideStatusCodes }: MatchUp) {
  return canonicalJson([matchUpStatus, winningSide, score, matchUpStatusCode, sideStatusCodes]);
}

/** A replayed writer can change a result without producing a result op. Compare its live draw only for subscribers. */
export function withOutcomeWriterNotices<T extends ResultType>(
  args: OutcomeNoticeOwner,
  matchUpId: string | undefined,
  write: () => T,
): T {
  const { drawDefinition, tournamentRecord } = args;
  if (!drawDefinition || outcomeWriterIdentity(drawDefinition)) return write();
  const event = noticeEvent(args);
  const assignments = assignmentSnapshot(drawDefinition);
  const identity = {
    announcedAssignments: new Set<string>(),
    event,
    tournamentId: tournamentRecord?.tournamentId,
    structureId: resolveStructureId(drawDefinition, matchUpId),
  };
  const before = getTopics().topics.includes(UPDATE_INCONTEXT_MATCHUP)
    ? new Map(getMatchUpsMap({ drawDefinition }).drawMatchUps.map((m) => [m.matchUpId, resultValue(m)]))
    : undefined;
  const result = withOutcomeWriterIdentity(drawDefinition, identity, write);
  if (!result.error) announceChangedAssignments(assignments, { ...args, event }, identity.announcedAssignments);
  if (!result.error && before) {
    for (const matchUp of getMatchUpsMap({ drawDefinition }).drawMatchUps) {
      if (before.get(matchUp.matchUpId) !== resultValue(matchUp))
        deferResult(matchUp.matchUpId, { drawDefinition, event, tournamentRecord });
    }
  }
  return result;
}
