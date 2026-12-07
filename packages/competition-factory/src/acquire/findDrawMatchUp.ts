import { getMappedStructureMatchUps, getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { getMatchUp } from '@Query/matchUps/getMatchUpFromMatchUps';
import { getDrawStructures } from './findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { ContextContent, ContextProfile, MatchUpsMap, ParticipantsProfile } from '@Types/factoryTypes';
import { DrawDefinition, Event, MatchUp, Participant, Structure, Tournament } from '@Types/tournamentTypes';
import { ErrorType, MATCHUP_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DRAW_DEFINITION, MATCHUP_ID } from '@Constants/attributeConstants';
import { HydratedMatchUp } from '@Types/hydrated';

/**
 * Public version of findDrawMatchUp: a copy of the matchUp, in context unless the caller asks otherwise, or the lookup's
 * error. The caller's params are not modified. Asked for no context, the copy is of the stored matchUp.
 */
export function publicFindDrawMatchUp(params: FindDrawMatchUpArgs & { inContext: false }): {
  matchUp?: MatchUp;
  error?: ErrorType;
};
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function publicFindDrawMatchUp(params: FindDrawMatchUpArgs): {
  matchUp?: HydratedMatchUp;
  error?: ErrorType;
};
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function publicFindDrawMatchUp(params: FindDrawMatchUpArgs): {
  matchUp?: MatchUp;
  error?: ErrorType;
} {
  const result =
    params.inContext === false
      ? findDrawMatchUp({ ...params, inContext: false })
      : findDrawMatchUp({ ...params, inContext: true });
  if (result.error) return { error: result.error };
  return { matchUp: makeDeepCopy(result.matchUp, false, true) };
}

type FindDrawMatchUpArgs = {
  tournamentParticipants?: Participant[];
  participantsProfile?: ParticipantsProfile;
  context?: { [key: string]: any };
  contextContent?: ContextContent;
  contextProfile?: ContextProfile;
  afterRecoveryTimes?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  inContext?: boolean;
  matchUpId: string;
  event?: Event;
};

type FindDrawMatchUpResult<M extends MatchUp> = {
  matchUp?: M;
  structure?: Structure;
  error?: ErrorType;
};

/** In context, the hydrated matchUp; otherwise the stored one, which carries none of the hydrated parent ids. */
export function findDrawMatchUp(
  params: FindDrawMatchUpArgs & { inContext: true },
): FindDrawMatchUpResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function findDrawMatchUp(params: FindDrawMatchUpArgs): FindDrawMatchUpResult<MatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function findDrawMatchUp(params: FindDrawMatchUpArgs): FindDrawMatchUpResult<MatchUp> {
  const paramsCheck = checkRequiredParameters(params, [{ [DRAW_DEFINITION]: true, [MATCHUP_ID]: true }]);
  if (paramsCheck.error) return paramsCheck;

  const {
    tournamentParticipants,
    participantsProfile,
    afterRecoveryTimes,
    tournamentRecord,
    contextProfile,
    drawDefinition,
    matchUpId,
    inContext,
    context,
    event,
  } = params;

  const { structures = [] } = getDrawStructures({ drawDefinition });

  const contextContent =
    params.contextContent ?? (contextProfile && getContextContent({ contextProfile, drawDefinition }));

  /**
   * ONLY THE STRUCTURE THAT HOLDS THE MATCHUP IS READ.
   *
   * This walked the draw's structures in order and asked each for ALL its matchUps until one of them
   * turned out to hold the id — so finding a matchUp in the eighth structure of a COMPASS read seven
   * structures to no purpose, and IN CONTEXT that is seven hydrations. Measured 2026-10-01
   * (`pipelineCost.test.ts`, 2,026 `setMatchUpStatus` calls): 5,432 structures read to find 3,938
   * matchUps, 258 of the surplus in context.
   *
   * Which structure holds it is asked of the SAME map the read below uses, so the two cannot
   * disagree; a structure the map does not place the matchUp in would not have returned it either.
   * The map is built once here rather than once per structure inside `getAllStructureMatchUps`.
   */
  const matchUpsMap = params.matchUpsMap ?? getMatchUpsMap({ drawDefinition });

  for (const structure of structures) {
    if (!structureHoldsMatchUp({ structureId: structure.structureId, matchUpsMap, matchUpId })) continue;

    /**
     * OUT OF CONTEXT, THE STORED MATCHUP IS READ FROM THE MAP. Asked for no context, the structure's read returns the
     * stored matchUps (its own, its groups', and their tie matchUps) and discards the round profiles it builds to
     * hydrate: the same objects are here in the map. Every scheduling write asked it once, so a run building a
     * structure's round profiles per placement spent most of its time doing so (SCHEDULING_PIPELINE_VNEXT.md § 7.0,
     * H0). A context profile still goes through the read, which may decorate what it returns.
     */
    if (!inContext && !contextProfile) {
      const stored = getMappedStructureMatchUps({ matchUpsMap, structureId: structure.structureId });
      const { matchUp } = getMatchUp({ matchUps: withTieMatchUps(stored), matchUpId });
      // the stored matchUp, without the parent ids a hydrated one carries
      if (matchUp) return { matchUp, structure };
      continue;
    }

    const { matchUps } = getAllStructureMatchUps({
      // IN CONTEXT, ONLY THIS MATCHUP IS HYDRATED. The structure's profiles — rounds, feeds, source
      // ranges — still come from all of its matchUps, which is everything a single matchUp's context
      // is derived from; what is skipped is the per-matchUp copy and hydration of every OTHER one.
      // Measured 2026-10-01 (`pipelineCost.test.ts`): the two in-context lookups a TEAM line score
      // makes were 11% of everything the pipeline spent, each hydrating a whole structure to read
      // one dual. `findDrawMatchUpInContext.test.ts` asserts the result is unchanged.
      hydrateMatchUpId: inContext ? matchUpId : undefined,
      tournamentParticipants,
      participantsProfile,
      afterRecoveryTimes,
      tournamentRecord,
      contextContent,
      drawDefinition,
      contextProfile,
      matchUpsMap,
      inContext,
      structure,
      context,
      event,
    });
    const { matchUp } = getMatchUp({ matchUps, matchUpId });

    if (matchUp) return { matchUp, structure };
  }

  return { error: MATCHUP_NOT_FOUND };
}

/**
 * The draw's top-level structure that holds the matchUp, or the dual it is a line of: a round robin's container, not
 * the group, which a matchUp's own `structureId` names. Read from the stored structures, so a matchUp with no context
 * is placed as well as a hydrated one.
 */
export function findMatchUpStructure({
  drawDefinition,
  matchUpId,
  matchUpsMap = getMatchUpsMap({ drawDefinition }),
}: {
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  matchUpId: string;
}): Structure | undefined {
  return getDrawStructures({ drawDefinition }).structures?.find((structure) =>
    structureHoldsMatchUp({ structureId: structure.structureId, matchUpsMap, matchUpId }),
  );
}

/** The matchUp itself, or the dual it is a line of, among the structure's own and its groups' matchUps. */
function structureHoldsMatchUp({
  matchUpsMap,
  structureId,
  matchUpId,
}: {
  matchUpsMap: MatchUpsMap;
  structureId: string;
  matchUpId: string;
}): boolean {
  return getMappedStructureMatchUps({ matchUpsMap, structureId }).some(
    (matchUp: any) =>
      matchUp.matchUpId === matchUpId ||
      matchUp.tieMatchUps?.some((tieMatchUp: any) => tieMatchUp.matchUpId === matchUpId),
  );
}

/** a structure's stored matchUps and, after them, the tie matchUps of each dual, as the structure's read lists them */
function withTieMatchUps(matchUps: MatchUp[]): MatchUp[] {
  return matchUps.concat(...matchUps.map((matchUp) => matchUp.tieMatchUps ?? []));
}
