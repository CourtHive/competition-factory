import { modifyDrawEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { positionedParticipantIds } from '@Helpers/entries/qualifyingSiblings';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { getFlightProfile } from '@Query/event/getFlightProfile';

// constants and types
import type { DrawDefinition, Entry, Event, Structure } from '@Types/tournamentTypes';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type ResequenceArgs = {
  drawDefinition: DrawDefinition;
  tournamentId?: string;
  structureId: string;
  event?: Event;
};

/**
 * Sequences the chain a qualifying structure was attached to: each QUALIFYING structure its qualifiers go on into has
 * a stageSequence at least one more than the structure feeding it, so a structure attached in front of sequence 1 is
 * the chain's sequence 1 and the one it feeds becomes sequence 2.
 *
 * A structure's stageSequence names the pool of entries it draws on, so the entries of the participants positioned in
 * a structure that is raised are raised with it (`entryStageSequence`, in the draw's entries and its flight's): its
 * members stay its own. Entries of the stage that are not positioned stay where they were: they are the pool of the
 * structure now in front. Only the chain attached to is touched, and only upward: a structure of another chain, and a
 * structure whose feeder was removed, keeps its sequence and so its pool.
 */
export function resequenceStructures({ drawDefinition, tournamentId, structureId, event }: ResequenceArgs) {
  const structures = drawDefinition.structures ?? [];
  const qualifyingStructure = (id?: string): Structure | undefined =>
    structures.find((structure) => structure.structureId === id && structure.stage === QUALIFYING);

  // each participant's entry is raised once, with the first structure of the chain they are positioned in: a
  // qualifier who has gone on into the next structure started in the one before
  const raised = new Map<string, number>();
  const visited = new Set<string>();
  let source = qualifyingStructure(structureId);
  while (source && !visited.has(source.structureId)) {
    visited.add(source.structureId);
    const sourceId = source.structureId;
    const link = drawDefinition.links?.find((candidate) => candidate.source.structureId === sourceId);
    const target = qualifyingStructure(link?.target.structureId);
    if (!target) break;
    const current = target.stageSequence ?? 1;
    const sequence = (source.stageSequence ?? 1) + 1;
    if (current < sequence) {
      target.stageSequence = sequence;
      for (const participantId of positionedParticipantIds(target)) {
        if (!raised.has(participantId)) raised.set(participantId, sequence - current);
      }
    }
    source = target;
  }

  if (raised.size) raiseEntries({ drawDefinition, tournamentId, event, raised });

  return { ...SUCCESS };
}

function raiseEntries({
  drawDefinition,
  tournamentId,
  raised,
  event,
}: Omit<ResequenceArgs, 'structureId'> & { raised: Map<string, number> }) {
  const raise = (entries?: Entry[]) => {
    let changed = false;
    for (const entry of entries ?? []) {
      const by = entry.entryStage === QUALIFYING ? raised.get(entry.participantId) : undefined;
      if (!by) continue;
      entry.entryStageSequence = (entry.entryStageSequence ?? 1) + by;
      changed = true;
    }
    return changed;
  };

  if (raise(drawDefinition.entries)) modifyDrawEntriesNotice({ drawDefinition, tournamentId, eventId: event?.eventId });

  // a flight's drawEntries are the draw's, held in the event's flight profile; the event's own entries are every
  // draw's and are not this draw's to change
  const flight = event
    ? getFlightProfile({ event }).flightProfile?.flights?.find(({ drawId }) => drawId === drawDefinition.drawId)
    : undefined;
  if (event && raise(flight?.drawEntries)) modifyEventNotice({ tournamentId, event });
}
