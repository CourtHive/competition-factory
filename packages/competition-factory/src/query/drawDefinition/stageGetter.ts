import { finishingPositionsOf, traversesByFinishingPosition } from '@Helpers/drawTopology/linkTraversal';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getSiblingPositionedIds } from '@Helpers/entries/qualifyingSiblings';
import { pushGlobalLog } from '@Functions/global/globalLog';

// Query
import { getDrawCompositionConstraints } from './getDrawCompositionConstraints';
import { getBestFinishers } from '@Query/drawDefinition/getBestFinishers';

// Acquire
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { findStructure } from '@Acquire/findStructure';

// Helpers
import { numericSort } from '@Tools/sorting';

// constants
import { ALTERNATE, FEED_IN, WILDCARD, LUCKY_LOSER, DIRECT_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { CONTAINER, PLAY_OFF, validStages } from '@Constants/drawDefinitionConstants';
import { ROUND_TARGET, TALLY } from '@Constants/extensionConstants';

// constants and types
import type { ErrorType } from '@Constants/errorConditionConstants';
import type {
  DrawDefinition,
  DrawLink,
  Entry,
  EntryStatusUnion,
  Event,
  Structure,
  TallyResult,
  Tournament,
} from '@Types/tournamentTypes';

export function stageExists({ stage, drawDefinition }: { stage: string; drawDefinition?: DrawDefinition }) {
  if (!validStages.includes(stage)) return false;

  // A stage exists if any structure is assigned to it, or if it's a valid stage name
  const hasStructure = drawDefinition?.structures?.some((s) => s.stage === stage);
  return hasStructure || validStages.includes(stage);
}

type StageStructuresArgs = {
  drawDefinition?: DrawDefinition;
  stageSequence?: number;
  stage?: string;
};

export function stageStructures({ stage, drawDefinition, stageSequence }: StageStructuresArgs) {
  if (!drawDefinition || !stage) return undefined;
  return drawDefinition.structures?.filter((structure: Structure) => {
    return structure.stage === stage && structure.stageSequence === stageSequence;
  });
}

export function stageAlternatesCount({ tournamentRecord }: { tournamentRecord?: Tournament }) {
  const { constraints } = getDrawCompositionConstraints({ tournamentRecord });
  // Unsanctioned: alternates always allowed
  return constraints?.maxAlternates ?? true;
}
export function getStageWildcardsCount({ tournamentRecord, event }: { tournamentRecord?: Tournament; event?: Event }) {
  const { constraints } = getDrawCompositionConstraints({ tournamentRecord, event });
  // Unsanctioned: no wildcard limit
  return constraints?.maxWildcards ?? Infinity;
}
type StageEntryCountArgs = {
  // counts a list other than the draw's own, e.g. an event's entries before any draw exists
  entries?: Entry[];
  drawDefinition?: DrawDefinition;
  entryStatus?: string;
  stage?: string;
  /**
   * One sequence of the stage (pre-qualifying is QUALIFYING sequence 1 when it feeds sequence 2): its entries, and
   * entries naming no sequence, as `getStageEntries` selects them. Without it, every sequence's entries count.
   */
  stageSequence?: number;
};
export function getStageEntryTypeCount({
  stage,
  drawDefinition,
  entryStatus,
  entries,
  stageSequence,
}: StageEntryCountArgs) {
  return (entries ?? drawDefinition?.entries ?? []).reduce(
    (p, c) =>
      c.entryStage === stage &&
      c.entryStatus === entryStatus &&
      (!stageSequence || !c.entryStageSequence || c.entryStageSequence === stageSequence)
        ? p + 1
        : p,
    0,
  );
}
/** An entry holding a `seed`, which the entry model does not declare. */
type SeededEntry = Entry & { seed?: number };

export function stageSeededEntries({
  stage,
  drawDefinition,
}: {
  // a draw's entries are read as present
  drawDefinition: Required<Pick<DrawDefinition, 'entries'>>;
  stage?: string;
}) {
  return drawDefinition.entries.reduce<SeededEntry[]>(
    (p, c: SeededEntry) => (c.entryStage === stage && c.seed ? p.concat(c) : p),
    [],
  );
}

type GetStageEntriesArgs = {
  entryStatuses?: EntryStatusUnion[];
  provisionalPositioning?: boolean;
  drawDefinition: DrawDefinition;
  placementGroup?: number;
  stageSequence?: number;
  structureId?: string;
  roundTarget?: number;
  stages?: string[];
  stage?: string;
};

export function getStageEntries({
  provisionalPositioning,
  placementGroup,
  drawDefinition,
  stageSequence,
  entryStatuses,
  structureId,
  roundTarget,
  stages,
  stage,
}: GetStageEntriesArgs) {
  const entries =
    drawDefinition.entries?.reduce<Entry[]>((entries, entry) => {
      const entryRoundTarget = firstClassOrExtension({ element: entry, attribute: 'roundTarget', name: ROUND_TARGET });
      const stageTarget =
        (stage && entry.entryStage === stage) ||
        (stages?.length && entry.entryStage && stages.includes(entry.entryStage));
      const matchesEntryType = !entryStatuses || (entry.entryStatus && entryStatuses.includes(entry.entryStatus));
      const entryStageSequence = entry.entryStageSequence ?? 1; // default to 1 if not present
      const sameStageSequence = !stageSequence || entryStageSequence === stageSequence;
      const targetMatch = !roundTarget || !entryRoundTarget || roundTarget === entryRoundTarget;

      return stageTarget && sameStageSequence && matchesEntryType && targetMatch ? entries.concat(entry) : entries;
    }, []) ?? [];

  // parallel qualifying structures share one pool: a structure's candidates exclude those positioned in its siblings
  const siblingPositionedIds = structureId ? getSiblingPositionedIds({ drawDefinition, structureId }) : undefined;
  if (siblingPositionedIds?.size)
    return entries.filter(({ participantId }) => !siblingPositionedIds.has(participantId));

  // handle POSITION entries
  if (structureId && stage === PLAY_OFF) {
    const { playoffEntries, error } = getPlayoffEntries({
      provisionalPositioning,
      drawDefinition,
      structureId,
    });
    if (error) {
      pushGlobalLog({ method: 'stageGetter', error: 'playoff entries' });
    }
    return (playoffEntries?.length ? playoffEntries : entries).filter(
      (entry) => !placementGroup || entry.placementGroup === placementGroup,
    );
  }
  return entries;
}

type GetPlayoffEntriesArgs = {
  provisionalPositioning?: boolean;
  drawDefinition: DrawDefinition;
  structureId: string;
};
function getPlayoffEntries({ provisionalPositioning, drawDefinition, structureId }: GetPlayoffEntriesArgs): {
  playoffEntries?: any[];
  error?: ErrorType;
} {
  const playoffEntries: any[] = [];
  const inboundLink: DrawLink | undefined = (drawDefinition.links ?? []).find(
    (link) => traversesByFinishingPosition(link, drawDefinition) && link.target.structureId === structureId,
  );
  if (inboundLink) {
    // links from round robins include an array of finishing positions
    // which qualify participants to travel across a link to a playoff structure
    const { structureId, bestOf, rankBy } = inboundLink.source;
    const finishingPositions = finishingPositionsOf(inboundLink.source);

    const { structure: sourceStructure } = findStructure({
      drawDefinition,
      structureId,
    });

    // for group participant results to be tallied,
    // the source structure must be a container of other structures
    if (sourceStructure?.structureType === CONTAINER) {
      const rrGroupStructures = sourceStructure.structures ?? [];

      // Build results for each RR group
      const allGroupResults = rrGroupStructures.map((structure) => {
        const positionAssignments = positionAssignmentsOf(structure) ?? [];
        const { structureId: groupStructureId } = structure;

        const results = Object.assign(
          {},
          ...positionAssignments
            .map((assignment) => {
              const { participantId } = assignment;
              const tallied = firstClassOrExtension({
                element: assignment,
                attribute: 'tally',
                name: TALLY,
              });

              return tallied && participantId ? { [participantId]: tallied } : undefined;
            })
            .filter(Boolean),
        );

        return { structureId: groupStructureId, results };
      });

      if (inboundLink.source.remainder) {
        collectRemainderEntries({
          provisionalPositioning,
          allGroupResults,
          drawDefinition,
          playoffEntries,
          inboundLink,
          structureId,
        });
      } else if (bestOf !== undefined && finishingPositions) {
        // bestOf mode: use cross-group ranking to select participants
        const { selectedParticipants } = getBestFinishers({
          groupResults: allGroupResults,
          provisionalPositioning,
          finishingPositions,
          bestOf,
          rankBy,
        });

        selectedParticipants.forEach((selected) => {
          // Placement group: guaranteed finishers get group based on their finishing position;
          // best finishers get a higher placement group number
          const isGuaranteed = finishingPositions.includes(selected.finishingPosition);
          const placementGroup = isGuaranteed
            ? [...finishingPositions].sort(numericSort).indexOf(selected.finishingPosition) + 1
            : [...finishingPositions].sort(numericSort).length + 1;

          playoffEntries.push({
            isBestFinisher: selected.isBestFinisher,
            groupingValue: selected.groupingValue,
            participantId: selected.participantId,
            GEMscore: selected.GEMscore,
            entryStatus: FEED_IN,
            entryStage: PLAY_OFF,
            placementGroup,
          });
        });
      } else {
        collectStandardEntries({
          provisionalPositioning,
          finishingPositions,
          allGroupResults,
          playoffEntries,
        });
      }
    }
  }

  return { playoffEntries };
}

type GroupResults = { structureId: string; results: Record<string, TallyResult> };
type PlayoffEntry = Entry & { groupingValue: string; placementGroup: number; GEMscore?: number };

function collectRemainderEntries({
  provisionalPositioning,
  allGroupResults,
  drawDefinition,
  playoffEntries,
  inboundLink,
  structureId,
}: GetPlayoffEntriesArgs & { allGroupResults: GroupResults[]; playoffEntries: PlayoffEntry[]; inboundLink: DrawLink }) {
  const priorPlayoffParticipantIds = new Set<string>();

  const otherBestOfLinks = (drawDefinition.links ?? []).filter(
    (link) =>
      traversesByFinishingPosition(link, drawDefinition) &&
      link.source.structureId === structureId &&
      link.target.structureId !== inboundLink.target.structureId &&
      link.source.bestOf !== undefined,
  );

  for (const otherLink of otherBestOfLinks) {
    const { structure: otherPlayoffStructure } = findStructure({
      structureId: otherLink.target.structureId,
      drawDefinition,
    });
    if (otherPlayoffStructure) {
      for (const assignment of positionAssignmentsOf(otherPlayoffStructure) ?? []) {
        if (assignment.participantId) {
          priorPlayoffParticipantIds.add(assignment.participantId);
        }
      }
    }
  }

  allGroupResults.forEach(({ structureId: groupStructureId, results }) => {
    Object.keys(results).forEach((participantId) => {
      if (!priorPlayoffParticipantIds.has(participantId)) {
        const participantResult = results[participantId];
        const { groupOrder, provisionalOrder, GEMscore } = participantResult;
        const finishingPosition = groupOrder || (provisionalPositioning && provisionalOrder);

        playoffEntries.push({
          groupingValue: groupStructureId,
          entryStage: PLAY_OFF,
          entryStatus: FEED_IN,
          placementGroup: finishingPosition || 1,
          participantId,
          GEMscore,
        });
      }
    });
  });
}

function collectStandardEntries({
  provisionalPositioning,
  finishingPositions,
  allGroupResults,
  playoffEntries,
}: {
  provisionalPositioning?: boolean;
  allGroupResults: GroupResults[];
  playoffEntries: PlayoffEntry[];
  finishingPositions?: number[];
}) {
  allGroupResults.forEach(({ structureId: groupStructureId, results }: GroupResults) => {
    const groupingValue = groupStructureId;

    const uniqueFinishingPositions = Object.keys(results).reduce((unique: any, key) => {
      const result = results[key];
      const finishingPosition = result.groupOrder || (provisionalPositioning && result.provisionalOrder);
      if (!unique.includes(finishingPosition)) {
        unique.push(finishingPosition);
      }
      return unique;
    }, []);

    const finishingPositionsAreUnique = uniqueFinishingPositions.length === Object.keys(results).length;

    const participantIds = Object.keys(results).filter((key) => {
      const result = results[key];
      const finishingPosition = result.groupOrder || (provisionalPositioning && result.provisionalOrder);
      // only a number can be one of the finishing positions
      return typeof finishingPosition === 'number' && finishingPositions?.includes(finishingPosition);
    });

    if (!provisionalPositioning || finishingPositionsAreUnique) {
      participantIds.forEach((participantId) => {
        const participantResult = results[participantId];
        const { groupOrder, provisionalOrder, GEMscore } = participantResult;
        const finishingPosition = groupOrder || (provisionalPositioning && provisionalOrder);

        // a participant with no order is in none of the finishing positions: group 0, as `indexOf` gave it
        const placementGroup =
          typeof finishingPosition === 'number'
            ? [...(finishingPositions ?? [])].sort(numericSort).indexOf(finishingPosition) + 1
            : 0;

        playoffEntries.push({
          entryStage: PLAY_OFF,
          entryStatus: FEED_IN,
          placementGroup,
          groupingValue,
          participantId,
          GEMscore,
        });
      });
    }
  });
}

/**
 * The entry statuses that take a stage's places open to entries not coming through qualifying: every
 * direct-entry status (wildcards included) and LUCKY_LOSER, which takes a place vacated by a withdrawal.
 * QUALIFIER is not among them: those entries fill the qualifier positions, which are subtracted from the
 * stage's draw positions before these are counted against what remains.
 *
 * The one list both `getStageSpace` (what entry into a draw allows) and `getEventEntrySpace` (what an
 * event or draw reports as open) count, so the two cannot drift.
 */
export const PLACE_TAKING_ENTRY_STATUSES: EntryStatusUnion[] = [...DIRECT_ENTRY_STATUSES, LUCKY_LOSER];

export function getStagePlaceTakingEntriesCount({
  stageSequence,
  drawDefinition,
  entries,
  stage,
}: Omit<StageEntryCountArgs, 'entryStatus'>) {
  return PLACE_TAKING_ENTRY_STATUSES.reduce(
    (count, entryStatus) =>
      count + getStageEntryTypeCount({ drawDefinition, entries, entryStatus, stage, stageSequence }),
    0,
  );
}
export function getStageWildcardEntriesCount({
  stage,
  drawDefinition,
  entries,
}: Omit<StageEntryCountArgs, 'entryStatus'>) {
  return getStageEntryTypeCount({
    entryStatus: WILDCARD,
    drawDefinition,
    entries,
    stage,
  });
}
export function stageAlternateEntries({ stage, drawDefinition }: StageEntryCountArgs) {
  return getStageEntryTypeCount({
    entryStatus: ALTERNATE,
    drawDefinition,
    stage,
  });
}
