import type { Tournament } from '@Types/tournamentTypes';

type ParticipantIdPrefixArgs = {
  tournamentRecord?: Tournament;
  /** `E` for an event's participants, `D` for a draw's */
  kind: 'E' | 'D';
  idPrefix?: string;
  index?: number;
};

/**
 * The prefix of the participant ids one event or draw generates, `${kind}-${index}-${idPrefix}`: the index keeps two
 * events' ids apart. Without one (an event generated on its own) it is the first index, from the record's event count,
 * that no participant of the record already carries, so a second event never takes the first one's participants.
 */
export function participantIdPrefix({ tournamentRecord, kind, idPrefix, index }: ParticipantIdPrefixArgs) {
  if (!idPrefix) return undefined;
  if (index !== undefined) return `${kind}-${index}-${idPrefix}`;

  const participantIds = (tournamentRecord?.participants ?? []).map(({ participantId }) => participantId);
  const isTaken = (candidate: number) =>
    participantIds.some((participantId) => participantId.startsWith(`${kind}-${candidate}-${idPrefix}-`));
  let candidate = tournamentRecord?.events?.length ?? 0;
  while (isTaken(candidate)) candidate += 1;
  return `${kind}-${candidate}-${idPrefix}`;
}
