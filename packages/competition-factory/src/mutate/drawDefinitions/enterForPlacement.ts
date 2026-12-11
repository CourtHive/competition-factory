import { placementStructureId } from '@Query/drawDefinition/drawPositionAssignmentRefusal';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { findTournamentParticipant } from '@Acquire/findTournamentParticipant';
import { addDrawEntries } from '@Mutate/drawDefinitions/addDrawEntries';
import { getEveryDrawFlight } from '@Query/event/getEveryDrawFlight';
import { decorateResult } from '@Functions/global/decorateResult';
import { addEventEntries } from '@Mutate/entries/addEventEntries';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { DrawDefinition, Entry, Event, StageTypeUnion, Tournament } from '@Types/tournamentTypes';
import { DIRECT_ACCEPTANCE, DIRECT_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { EXISTING_FLIGHT } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type PlacementEntryArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  participantId?: string;
  drawPosition?: number;
  structureId?: string;
  event?: Event;
};

/** the entries a placement adds before it seats a participant (`assignDrawPosition({ autoEnter: true })`) */
export type PlacementEntry = {
  entryStageSequence?: number;
  entryStage: StageTypeUnion;
  /** the participant's event entry, when they have one and lack only the draw entry */
  eventEntry?: Entry;
  inDraw: boolean;
};

// the stages a participant is entered INTO; a participant reaches every other stage (CONSOLATION, PLAY_OFF,
// VOLUNTARY_CONSOLATION) from one of these, so a placement there names someone already entered
const ENTRY_STAGES: ReadonlySet<string> = new Set([MAIN, QUALIFYING]);

/**
 * The entries a placement must add so the participant it seats is entered in the draw's event and in the draw, or
 * `undefined` when it adds none. Writes nothing.
 *
 * Nothing is planned where the placement itself decides: a participant the tournament does not have
 * (`PARTICIPANT_NOT_FOUND`), one already seated in the structure (a re-assertion), or a seat in a stage no one is
 * entered into. The stage of the entries is the stage of the structure seated (its container for a round robin group),
 * and a QUALIFYING structure after the first in a chain gives its `stageSequence` as the `entryStageSequence`.
 */
export function placementEntryOf({
  tournamentRecord,
  drawDefinition,
  participantId,
  drawPosition,
  structureId,
  event,
}: PlacementEntryArgs): PlacementEntry | undefined {
  if (!tournamentRecord || !drawDefinition || !event || !participantId || !structureId || !drawPosition)
    return undefined;
  if (!findTournamentParticipant({ tournamentRecord, participantId }).participant) return undefined;

  const found = findStructure({
    structureId: placementStructureId({ drawDefinition, drawPosition, structureId }),
    drawDefinition,
  });
  const structure = found.containingStructure ?? found.structure;
  if (!structure?.stage || !ENTRY_STAGES.has(structure.stage)) return undefined;

  const seated = structureAssignedDrawPositions({ structure }).positionAssignments?.some(
    (assignment) => assignment.participantId === participantId,
  );
  if (seated) return undefined;

  const eventEntry = event.entries?.find((entry) => entry.participantId === participantId);
  const inDraw = !!drawDefinition.entries?.some((entry) => entry.participantId === participantId);
  if (eventEntry && inDraw) return undefined;

  const entryStage = structure.stage;
  const stageSequence = structure.stageSequence ?? 1;
  const entryStageSequence = entryStage === QUALIFYING && stageSequence > 1 ? stageSequence : undefined;

  return { entryStageSequence, entryStage, eventEntry, inDraw };
}

/**
 * Enters the participant a placement seats, as the entry writers enter them, and with their notices: the event entry
 * through `addEventEntries` (its eligibility checks: participant type and role, gender, and the event's category,
 * enforced as an operator's entry enforces it), then the draw entry through `addDrawEntries` (stage, stage space and
 * sanctioned limits, shared individuals, and the flight's `drawEntries`). A participant entered in another of the
 * event's draws or flights is refused with `EXISTING_FLIGHT`, as `addFlight` refuses them.
 *
 * Every refusal is the writer's own. It may come after an earlier entry was written, so the caller runs this on a
 * working copy first (`composeDrawMutation`) and writes only what composed.
 */
export function enterForPlacement(
  { tournamentRecord, drawDefinition, participantId, event }: PlacementEntryArgs,
  { entryStageSequence, entryStage, eventEntry, inDraw }: PlacementEntry,
): ResultType {
  const stack = 'assignDrawPosition';
  if (!tournamentRecord || !drawDefinition || !event || !participantId) return { ...SUCCESS };

  const inOtherFlight = getEveryDrawFlight({ event }).some(
    (flight) =>
      flight.drawId !== drawDefinition.drawId &&
      flight.drawEntries?.some((entry) => entry.participantId === participantId),
  );
  if (inOtherFlight)
    return decorateResult({ result: { error: EXISTING_FLIGHT }, context: { participantIds: [participantId] }, stack });

  if (!eventEntry) {
    const result = addEventEntries({
      participantIds: [participantId],
      enforceCategory: true,
      entryStageSequence,
      tournamentRecord,
      entryStage,
      event,
    });
    if (result.error) return decorateResult({ result, stack });
  }

  if (!inDraw) {
    // a participant entered in the event keeps the direct-entry status they hold there (a WILDCARD stays one);
    // any other status (an ALTERNATE, say) is not a seat in the field, which the placement now gives them
    const eventStatus = eventEntry?.entryStatus;
    const entryStatus = eventStatus && DIRECT_ENTRY_STATUSES.includes(eventStatus) ? eventStatus : DIRECT_ACCEPTANCE;
    const result = addDrawEntries({
      participantIds: [participantId],
      drawId: drawDefinition.drawId,
      entryStageSequence,
      tournamentRecord,
      drawDefinition,
      entryStatus,
      entryStage,
      event,
    });
    if (result.error) return decorateResult({ result: result as ResultType, stack });
  }

  return { ...SUCCESS };
}
