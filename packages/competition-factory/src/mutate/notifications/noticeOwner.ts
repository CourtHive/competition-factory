import { getTournamentId, getTournamentRecords } from '@Global/state/globalState';
import { findEvent } from '@Acquire/findEvent';

// types
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { TournamentRecords } from '@Types/factoryTypes';

type NoticeOwner = { tournamentId?: string; eventId?: string };
type NoticeOwnerArgs = NoticeOwner & { drawDefinition?: DrawDefinition; drawId?: string };

/** The loaded tournament and event whose record holds this very draw: a draw a write holds is unambiguous by reference. */
function holderOf(records: TournamentRecords, drawDefinition: DrawDefinition): NoticeOwner | undefined {
  for (const record of Object.values(records)) {
    const event = record?.events?.find((candidate) => candidate?.drawDefinitions?.includes(drawDefinition));
    if (event) return { tournamentId: record.tournamentId, eventId: event.eventId };
  }
  return undefined;
}

/**
 * The tournament (and event) that owns the draw a notice is raised for. Notices for a held draw, its structures,
 * matchUps and assignments are buffered per tournament, so every emission for one entity must name the same owner,
 * whether or not its caller passed one.
 *
 * A named tournament wins. Otherwise the loaded record holding the draw itself is the owner: that is the record the
 * write is operating on, even when another loaded tournament shares the draw's id. A draw not held by reference (a
 * working copy) is looked up by id, an id two tournaments hold resolving to the active tournament when it is one of
 * them, and to no owner otherwise. The event is filled only from the same tournament.
 */
export function noticeOwner({ tournamentId, eventId, drawDefinition, drawId }: NoticeOwnerArgs): NoticeOwner {
  drawId ??= drawDefinition?.drawId;
  if ((tournamentId && eventId) || (!drawId && !eventId)) return { tournamentId, eventId };

  const records: TournamentRecords = getTournamentRecords() ?? {};
  const held = drawDefinition && holderOf(records, drawDefinition);
  const found = held ?? lookup(records, { tournamentId, eventId, drawId });
  if (!found?.tournamentId || (tournamentId && found.tournamentId !== tournamentId)) return { tournamentId, eventId };
  return { tournamentId: found.tournamentId, eventId: eventId ?? found.eventId };
}

function lookup(records: TournamentRecords, { tournamentId, eventId, drawId }: NoticeOwnerArgs): NoticeOwner {
  const found = findEvent({
    tournamentRecords: records,
    tournamentId: tournamentId ?? getTournamentId(),
    eventId,
    drawId,
  });
  return found.error ? {} : { tournamentId: found.tournamentId, eventId: found.event?.eventId };
}

/**
 * The buffer key of a notice for a held entity. Two loaded tournaments may share an entity id, so the key names the
 * owning tournament: repeated writes to one entity coalesce, and the same id in another tournament keeps its own notice.
 */
export function heldNoticeKey(entityId: string, tournamentId?: unknown) {
  return typeof tournamentId === 'string' && tournamentId ? `${tournamentId}|${entityId}` : entityId;
}

/** The entity id a `heldNoticeKey` was built from, for a reader that replays a recorded notice. */
export function heldNoticeEntityId(key: string, tournamentId?: unknown) {
  const prefix = typeof tournamentId === 'string' && tournamentId ? `${tournamentId}|` : undefined;
  return prefix && key.startsWith(prefix) ? key.slice(prefix.length) : key;
}
