import {
  addNotice,
  deleteNotice,
  DEFERRED_PAYLOAD,
  getCapturedStamps,
  getPayloads,
  hasTopic,
  markModified,
} from '@Global/state/globalState';
import { dropStaleStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { dropLegacyStatusCodes } from '@Helpers/drawTopology/legacyStatusCodes';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getDrawPositionSides } from '@Query/matchUps/getDrawPositionSides';
import { drawOrigin, eventOrigin } from '@Query/readModel/readModelRows';
import { heldNoticeKey, noticeOwner } from '@Mutate/notifications/noticeOwner';
import { originalNoticeValue } from '@Global/state/noticePayloadAudit';
import { requireParams } from '@Helpers/parameters/requireParams';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { nowMs, type ClockEffect } from '@Tools/clock';

// constants and types
import { ErrorType, MISSING_DRAW_DEFINITION, MISSING_MATCHUP } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, MatchUp, Structure } from '@Types/tournamentTypes';
import { DRAW_DEFINITION, STRUCTURE } from '@Constants/attributeConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ADD_DRAW_DEFINITION,
  ADD_MATCHUPS,
  DELETED_DRAW_IDS,
  DELETED_MATCHUP_IDS,
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  MODIFY_SEED_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';

/** Explicit primitive effects keep a private replay off the live provider and clock. */
export type NoticeEffects = {
  planStamp?: (entity: { updatedAt?: string | Date }) => void;
  readClock: (effect: ClockEffect) => number;
  addNotice: typeof addNotice;
  getCapturedStamps: typeof getCapturedStamps;
  /** whether a notice on the topic can be delivered; absent, every topic is taken to be wanted */
  wantsTopic?: (topic: string) => boolean;
};
export const liveNoticeEffects: NoticeEffects = {
  readClock: nowMs,
  addNotice,
  getCapturedStamps,
  wantsTopic: hasTopic,
};

/**
 * The next `updatedAt` for an entity: now, or 1 ms past its previous stamp when that is already now or later, so a
 * stamp always moves on (an ordering value, not an event instant). Under a fixed or backward clock an equality-only
 * bump gave T, T+1, T.
 *
 * ONCE PER CALL: inside an engine call, an entity already stamped in that call keeps its stamp,
 * so a stamp means "changed in this call" however many notices the call raised for it. v2 writes the same value
 * (`outcome/ops.ts` `nextStamp`). Outside an engine call, or with a state provider that keeps no ledger, every
 * stamp moves on, as before.
 */
function stampUpdatedAt(entity?: { updatedAt?: string | Date } | null, effects = liveNoticeEffects) {
  if (!entity) return;
  if (effects.planStamp) return effects.planStamp(entity);
  const stamped = effects.getCapturedStamps();
  if (stamped?.has(entity)) return;
  entity.updatedAt = nextUpdatedAt(entity.updatedAt, effects.readClock({ kind: 'updatedAt', target: entity }));
  stamped?.add(entity);
}

export function nextUpdatedAt(previous: string | Date | undefined, timeStamp: number) {
  const prevMs = typeof previous === 'string' ? new Date(previous).getTime() : previous?.getTime();
  const next = prevMs !== undefined && !Number.isNaN(prevMs) && timeStamp <= prevMs ? prevMs + 1 : timeStamp;
  return new Date(next).toISOString();
}

function drawUpdatedAt(drawDefinition: DrawDefinition, structureIds?: string[], effects = liveNoticeEffects) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const relevantStructureIds = structureIds?.filter(Boolean);

  stampUpdatedAt(drawDefinition, effects);
  drawDefinition.structures?.filter(Boolean).forEach((structure) => {
    if (!relevantStructureIds?.length || relevantStructureIds?.includes(structure.structureId)) {
      stampUpdatedAt(structure, effects);
    }
  });

  return { ...SUCCESS };
}

/**
 * Whether a draw notice can be delivered, asked once per engine call: a call raises the notice many times over, and
 * its subscriptions do not change while it runs. The call's stamp ledger identifies it; without one, asked every time.
 */
let askedFor: WeakSet<object> | undefined;
let wanted = true;
function drawNoticeWanted(effects: NoticeEffects): boolean {
  if (!effects.wantsTopic) return true;
  const ledger = effects.getCapturedStamps();
  if (!ledger) return effects.wantsTopic(MODIFY_DRAW_DEFINITION);
  if (ledger !== askedFor) {
    wanted = effects.wantsTopic(MODIFY_DRAW_DEFINITION);
    askedFor = ledger;
  }
  return wanted;
}

/**
 * The structures of the draw a notice reports changed: those it has just stamped (the ones named, or every structure
 * when none is), with every structure the engine call stamped before it. A stamp means "changed in this call", so
 * inside an engine call the last notice for a draw lists each structure the call changed so far; the buffer joins the
 * lists of the notices it coalesces (`preserveNoticeIdentity`).
 */
function changedStructureIds(drawDefinition: DrawDefinition, structureIds?: string[], effects = liveNoticeEffects) {
  const named = structureIds?.some(Boolean) ? structureIds : undefined;
  const stamped = effects.getCapturedStamps();
  const changed: string[] = [];
  // one pass and one array: this runs for every notice a call raises
  for (const structure of drawDefinition.structures ?? []) {
    if (!structure) continue;
    if (!named || named.includes(structure.structureId) || stamped?.has(structure)) changed.push(structure.structureId);
  }
  return changed;
}

/** Stamp a matchUp to mark that it has just been modified: `stampUpdatedAt`, so once per call. */
function stampMatchUpUpdatedAt(
  matchUp?: MatchUp | null,
  effects = liveNoticeEffects,
  drawDefinition?: DrawDefinition,
  structureId?: string,
) {
  // a write leaves no pre-8.0.0 positional codes on a matchUp it touches (`dropLegacyStatusCodes`), and no reason
  // that no longer describes its result (`dropStaleStatusReasons`)
  if (!effects.planStamp) {
    dropLegacyStatusCodes(matchUp);
    dropStaleStatusReasons(matchUp, drawDefinition, structureId);
  }
  stampUpdatedAt(matchUp, effects);
}

/**
 * What the notices of a write would stamp, for a write made with `suppressNotifications`: its matchUps, then the draw and
 * its top-level structures, and the record marked modified (so it takes the factory stamp), with nothing announced.
 * What a write stores does not depend on whether it is announced.
 */
export function stampUnannounced({
  drawDefinition,
  tournamentId,
  matchUps,
}: {
  drawDefinition?: DrawDefinition;
  tournamentId?: string;
  matchUps?: MatchUp[];
}) {
  for (const matchUp of matchUps ?? []) stampMatchUpUpdatedAt(matchUp, liveNoticeEffects, drawDefinition);
  if (drawDefinition) drawUpdatedAt(drawDefinition);
  markModified(tournamentId);
}

type AddMatchUpsNoticeArgs = {
  drawDefinition?: DrawDefinition;
  tournamentId?: string;
  matchUps: MatchUp[];
  eventId?: string;
};
export function addMatchUpsNotice({ drawDefinition, tournamentId, matchUps, eventId }: AddMatchUpsNoticeArgs) {
  if (drawDefinition) drawUpdatedAt(drawDefinition);
  // Stamp each matchUp's own updatedAt so downstream consumers (TMX
  // matchUps table, arena relay, audit log) can distinguish freshly-
  // touched matchUps from stale ones without walking drawDefinition.
  if (Array.isArray(matchUps)) {
    for (const matchUp of matchUps) stampMatchUpUpdatedAt(matchUp, liveNoticeEffects, drawDefinition);
  }
  addNotice({
    payload: { matchUps, tournamentId, eventId },
    topic: ADD_MATCHUPS,
  });

  return { ...SUCCESS };
}

type DeleteMatchUpsNoticeArga = {
  drawDefinition?: DrawDefinition;
  tournamentId?: string;
  matchUpIds: string[];
  eventId?: string;
  action?: any;
};
export function deleteMatchUpsNotice({
  drawDefinition,
  tournamentId,
  matchUpIds,
  eventId,
  action,
}: DeleteMatchUpsNoticeArga) {
  if (drawDefinition) drawUpdatedAt(drawDefinition);
  const owner = noticeOwner({ tournamentId, eventId, drawDefinition }).tournamentId;
  addNotice({
    topic: DELETED_MATCHUP_IDS,
    payload: {
      tournamentId,
      matchUpIds,
      eventId,
      action,
    },
  });
  for (const matchUpId of matchUpIds) {
    deleteNotice({ key: matchUpId });
    // an in-context notice is keyed by its tournament as well
    if (tournamentId) deleteNotice({ key: heldNoticeKey(matchUpId, tournamentId), topic: UPDATE_INCONTEXT_MATCHUP });
  }
  // matchUp notices are keyed by tournament: purge this tournament's (every tournament's, when none is known)
  const deleted = new Set(matchUpIds);
  purgeQueued(
    MODIFY_MATCHUP,
    (payload) =>
      !!payload?.matchUp && deleted.has(payload.matchUp.matchUpId) && (!owner || payload.tournamentId === owner),
    (payload) => heldNoticeKey(payload.matchUp?.matchUpId ?? '', payload.tournamentId),
  );

  return { ...SUCCESS };
}

type WriterIdentity = { tournamentId?: string; event?: Event; structureId?: string };
const assignmentReports = new WeakMap<DrawDefinition, Set<string>>();

export function recordAssignmentNotice(draw: DrawDefinition, structureId: string) {
  const reports = assignmentReports.get(draw);
  reports?.add(structureId);
  return !!reports;
}

/** Only the outer scoring writer has to compare a draw's assignments. Nested writers share its observations. */
export function withAssignmentReports<T>(draw: DrawDefinition, write: (reports?: Set<string>) => T): T {
  if (assignmentReports.has(draw)) return write();
  const reports = new Set<string>();
  assignmentReports.set(draw, reports);
  try {
    return write(reports);
  } finally {
    assignmentReports.delete(draw);
  }
}

const writerIdentities = new WeakMap<DrawDefinition, WriterIdentity>();

/** Only live writes to this draw inherit the outcome's owner. A draft or another loaded draw has its own identity. */
export function outcomeWriterIdentity(drawDefinition?: DrawDefinition) {
  return drawDefinition && writerIdentities.get(drawDefinition);
}

export function withOutcomeWriterIdentity<T>(draw: DrawDefinition, identity: WriterIdentity, write: () => T): T {
  const previous = writerIdentities.get(draw);
  writerIdentities.set(draw, identity);
  try {
    return write();
  } finally {
    if (previous) writerIdentities.set(draw, previous);
    else writerIdentities.delete(draw);
  }
}

type ModifyMatchUpNoticeArgs = {
  /**
   * Optional in the type, but PASS IT. The notice's `structureId` is resolved from it, and a
   * subscriber that cannot place a matchUp cannot route the notice — CFS uses `structureId` for
   * structure-grain cache eviction, and `winnerMatchUpId` / `loserMatchUpId` are projected
   * read-model columns.
   *
   * It stayed optional deliberately. Passing it was believed to emit a redundant draw notice per
   * matchUp; it does not — `modifyDrawNotice` keys its `addNotice` by the draw (within its tournament),
   * so they collapse onto one (measured: 24 and 48 matchUp notices against 1 draw notice either
   * way). But requiring it in the TYPE cascades into five more files, two of which legitimately
   * hold a `drawId` and let the callee resolve the draw, and the guards that cascade forces are the
   * shape that drops a notice silently. The guarantee lives in `noticeStructureId.test.ts` instead,
   * which sweeps a spread of operations and asserts no MODIFY_MATCHUP names a structure it cannot —
   * a behavioural check no `!` can satisfy.
   */
  drawDefinition?: DrawDefinition;
  tournamentId?: string;
  structureId?: string;
  matchUp: MatchUp;
  eventId?: string;
  context?: any;
  /**
   * The event this matchUp belongs to. Supplied so the notice can carry the SANCTIONING ORIGIN —
   * one tournamentRecord can hold events sanctioned by several organisations, and a subscriber
   * driving fan-out must be able to attribute a change without resolving the event itself.
   *
   * Callers rarely need to add it: `paramsMiddleware` already resolves `drawId` (or
   * `matchUp.drawId`) into `params.event`, so most engine-entry methods receive it and only need to
   * destructure it.
   */
  event?: any;
};

/**
 * Resolve the structure a matchUp lives in, for notice ATTRIBUTION only.
 *
 * Stored matchUps carry no `structureId` — only inContext ones do — so a notice emitted from the
 * mutation path has nothing to read. Callers that already hold a `structure` should pass
 * `structureId` explicitly; this is the fallback that keeps the envelope populated for the 57 of 61
 * `modifyMatchUpNotice` call sites that do not, every score path among them.
 *
 * Returns the id of the structure DIRECTLY holding the matchUp — for round robins that is the group
 * (child) structure, matching what `allTournamentMatchUps` reports inContext. Conformance with that
 * convention is asserted in noticeStructureId.test.ts; a subscriber must not have to know which of
 * two vocabularies a given topic used.
 */
export function resolveStructureId(drawDefinition?: DrawDefinition, matchUpId?: string): string | undefined {
  if (!drawDefinition?.structures?.length || !matchUpId) return undefined;

  const search = (structures: Structure[]): string | undefined => {
    for (const structure of structures) {
      // Depth first: the group structure owns the matchUp, not its round-robin parent.
      const children = structuresOf(structure);
      if (children?.length) {
        const found = search(children);
        if (found) return found;
      }
      if (
        matchUpsOf(structure)?.some(
          (matchUp) =>
            matchUp.matchUpId === matchUpId || matchUp.tieMatchUps?.some((line) => line.matchUpId === matchUpId),
        )
      )
        return structure.structureId;
    }
    return undefined;
  };

  return search(drawDefinition.structures);
}

/**
 * The top-level structure whose subtree holds the matchUp: a round robin's container for a group's matchUp, and the
 * structure of the dual for one of its lines. The level `drawUpdatedAt` stamps at.
 */
export function topLevelStructureId(drawDefinition: DrawDefinition, matchUpId: string): string | undefined {
  const holds = (structure: Structure): boolean =>
    !!matchUpsOf(structure)?.some(
      (matchUp) => matchUp.matchUpId === matchUpId || matchUp.tieMatchUps?.some((line) => line.matchUpId === matchUpId),
    ) || !!structuresOf(structure)?.some(holds);
  return drawDefinition.structures?.find(holds)?.structureId;
}

export function modifyMatchUpNotice(
  { drawDefinition, tournamentId, structureId, context, eventId, matchUp, event }: ModifyMatchUpNoticeArgs,
  effects = liveNoticeEffects,
) {
  if (!matchUp) {
    pushGlobalLog({ method: 'drawNotifications', error: MISSING_MATCHUP });
    return { error: MISSING_MATCHUP };
  }
  // Resolve ONCE and use everywhere. Previously the fallback was applied to this notice's own payload
  // but not to the drawNotice below, so a caller supplying `event` (and not `eventId`) produced a
  // MODIFY_MATCHUP that could be attributed and a MODIFY_DRAW_DEFINITION that could not — from the
  // same call. One unattributable notice is enough to cost a consumer the whole batch's granularity.
  const owner = outcomeWriterIdentity(drawDefinition);
  event ??= owner?.event;
  // every notice for this matchUp names its owning tournament, so they coalesce on one key
  const resolved = noticeOwner({
    tournamentId: tournamentId ?? owner?.tournamentId,
    drawId: (matchUp as { drawId?: string }).drawId,
    eventId: eventId ?? event?.eventId,
    drawDefinition,
  });
  tournamentId = resolved.tournamentId;
  const resolvedEventId = resolved.eventId;

  const resolvedStructureId = structureId ?? resolveStructureId(drawDefinition, matchUp.matchUpId);
  if (drawDefinition) {
    // the draw and the ONE top-level structure that holds the matchUp are stamped: a stamp
    // means "changed in this call", and the other structures did not change. Until 2026-10-24 every top-level
    // structure was stamped unless the caller named one; nothing in the factory or its consumers reads a structure's
    // stamp. A matchUp no top-level structure is found to hold still stamps every structure, as before.
    const stampedStructureId = topLevelStructureId(drawDefinition, matchUp.matchUpId) ?? structureId;
    const structureIds = stampedStructureId ? [stampedStructureId] : undefined;
    modifyDrawNotice(
      {
        drawDefinition,
        structureIds,
        structureId: resolvedStructureId,
        tournamentId,
        eventId: resolvedEventId,
      },
      effects,
    );
  }
  // Stamp the matchUp itself so consumers can see at-a-glance that it
  // was just touched (complements the drawDefinition + structure
  // timestamps written above via `modifyDrawNotice`).
  stampMatchUpUpdatedAt(matchUp, effects, drawDefinition, structureId);
  // Most-specific grain wins. A matchUp lives in a DRAW, and an origin system supplies only the grains
  // it actually models — a UTR flight carries tournament + draw ids with NO event grain at all
  // (see drawOrigin in readModelRows). Resolving only the event origin would leave those notices with
  // no attribution whatsoever, which is the case fan-out most needs. One coherent origin per notice
  // rather than two organisationIds that could disagree.
  const origin = drawOrigin(drawDefinition) ?? eventOrigin(event);
  effects.addNotice({
    topic: MODIFY_MATCHUP,
    // eventId/drawId/structureId ride the ENVELOPE, not just the entity. A subscriber that only needs
    // to know WHICH event changed — cache eviction, fan-out routing — should not have to resolve the
    // matchUp to find out. `drawDefinition` is optional here, so drawId is best-effort.
    payload: {
      matchUp,
      tournamentId,
      eventId: resolvedEventId,
      drawId: drawDefinition?.drawId ?? (matchUp as any)?.drawId,
      // Best-effort, same as drawId above: an explicit caller value wins, otherwise resolve it from
      // the drawDefinition so the envelope is populated regardless of call site.
      structureId: resolvedStructureId,
      // WHICH SIDE each drawPosition is on, and ONLY while `drawPositions` cannot say. The array is
      // compacted, so a matchUp awaiting its second participant ships as `[4]` and a subscriber
      // reading `drawPositions[sideNumber - 1]` indexes past the end — or, reading the other way,
      // seats the arrival on side 1 when it belongs on side 2. Absent once both positions are
      // present, because side 1 is then the numerically lower one and the subscriber can say so
      // itself. Absent also when it cannot be resolved — never a guess.
      drawPositionSides: getDrawPositionSides({ structureId: resolvedStructureId, drawDefinition, matchUp }),
      // The sanctioning source, flattened — same vocabulary as the read-model's
      // origin_organisation_id / origin_tournament_id / origin_event_id. Absent when the event
      // declares no origin, which is the ordinary single-sanction case.
      originOrganisationId: origin?.organisationId,
      originTournamentId: origin?.tournamentId,
      originEventId: origin?.eventId,
      originDrawId: (origin as any)?.drawId,
      context,
    },
    key: heldNoticeKey(matchUp.matchUpId, tournamentId),
  });

  return { ...SUCCESS };
}

type DeferredQuery = { query: (args: unknown) => unknown; args: unknown };
const deferredQueries = new WeakMap<object, DeferredQuery>();

/** A lazy read with an explicit binding, inspectable without invoking a subscriber's payload builder. */
export function deferredQuery<A, T>(query: (args: A) => T, args: A): () => T {
  const binding: DeferredQuery = { query: query as (args: unknown) => unknown, args };
  const read = () => binding.query(binding.args) as T;
  deferredQueries.set(read, binding);
  return read;
}

export function deferredQueryBinding(read: object) {
  // a read-only view of a lazy notice shares its binding, including later argument rebinding
  /* v8 ignore next -- @preserve: compiled out of every published bundle */
  if (__NOTICE_PAYLOAD_DIAGNOSTICS__) read = originalNoticeValue(read);
  return deferredQueries.get(read);
}

/** the payload a deferred in-context notice builds when it is read; exported for a notice raised again as recorded */
export function inContextNoticePayload({ inContextMatchUp, ...identity }: InContextNoticeArgs) {
  const built = inContextMatchUp();
  return built ? { inContextMatchUp: built, ...identity } : undefined;
}

type InContextNoticeArgs = {
  inContextMatchUp: () => HydratedMatchUp | undefined;
  tournamentId?: string;
  structureId?: string;
  eventId?: string;
  drawId?: string;
};

/** Hydrate only when delivered. The buffer coalesces repeated writes by matchUp, per tournament. */
export function deferInContextMatchUp(
  { matchUpId, inContextMatchUp, ...identity }: InContextNoticeArgs & { matchUpId: string },
  effects = liveNoticeEffects,
) {
  effects.addNotice({
    payload: {
      [DEFERRED_PAYLOAD]: deferredQuery(inContextNoticePayload, { inContextMatchUp, ...identity }),
      ...identity,
      matchUpId,
    },
    topic: UPDATE_INCONTEXT_MATCHUP,
    key: heldNoticeKey(matchUpId, identity.tournamentId),
  });
  return { ...SUCCESS };
}

export function updateInContextMatchUp({
  tournamentId,
  inContextMatchUp,
}: {
  tournamentId?: string;
  inContextMatchUp?: Partial<HydratedMatchUp> | null;
}) {
  if (!inContextMatchUp) {
    return { error: MISSING_MATCHUP };
  }
  addNotice({
    payload: { inContextMatchUp, tournamentId },
    topic: UPDATE_INCONTEXT_MATCHUP,
    key: inContextMatchUp.matchUpId ? heldNoticeKey(inContextMatchUp.matchUpId, tournamentId) : undefined,
  });

  return { ...SUCCESS };
}

type AddDrawNoticeArgs = {
  drawDefinition?: DrawDefinition;
  tournamentId?: string;
  eventId?: string;
};
export function addDrawNotice(
  { tournamentId, eventId, drawDefinition }: AddDrawNoticeArgs,
  effects = liveNoticeEffects,
): {
  success?: boolean;
  error?: ErrorType;
} {
  if (!drawDefinition) {
    pushGlobalLog({ method: 'drawNotifications', error: MISSING_DRAW_DEFINITION });
    return { error: MISSING_DRAW_DEFINITION };
  }
  drawUpdatedAt(drawDefinition, undefined, effects);
  effects.addNotice({
    payload: { drawDefinition, tournamentId, eventId },
    topic: ADD_DRAW_DEFINITION,
    key: drawDefinition.drawId,
  });

  return { ...SUCCESS };
}

type DeleteDrawNoticeArgs = {
  tournamentId?: string;
  eventId?: string;
  drawId: string;
};
export function deleteDrawNotice({ tournamentId, eventId, drawId }: DeleteDrawNoticeArgs) {
  // NB: the DELETED_DRAW_IDS notice is added WITHOUT a key (mirroring
  // deleteMatchUpsNotice's DELETED_MATCHUP_IDS). The `deleteNotice({ key: drawId })`
  // purge below removes prior keyed notices for this draw (ADD/MODIFY_DRAW_DEFINITION)
  // that are now moot — but deleteNotice filters on key alone, so a keyed
  // DELETED_DRAW_IDS here would purge itself and never be delivered.
  addNotice({
    payload: { drawId, tournamentId, eventId },
    topic: DELETED_DRAW_IDS,
  });
  deleteNotice({ key: drawId });
  // notices for the draw, its structures and its matchUps are keyed by tournament: purge those this tournament's
  // draw queued (every tournament's, when the deleting call names none)
  const queuedFor = (payload: QueuedPayload) =>
    payload?.drawId === drawId && (!tournamentId || payload.tournamentId === tournamentId);
  purgeQueued(MODIFY_DRAW_DEFINITION, queuedFor, (payload) => heldNoticeKey(drawId, payload.tournamentId));
  purgeQueued(MODIFY_SEED_ASSIGNMENTS, queuedFor, (payload) =>
    heldNoticeKey(seedNoticeKey(drawId, payload.structureId ?? ''), payload.tournamentId),
  );
  purgeQueued(MODIFY_POSITION_ASSIGNMENTS, queuedFor, (payload) =>
    heldNoticeKey(payload.structureId ?? '', payload.tournamentId),
  );

  return { ...SUCCESS };
}

type QueuedPayload = { tournamentId?: string; drawId?: string; structureId?: string; matchUp?: { matchUpId: string } };

/** Delete the queued notices of a topic whose payload matches, each by the key it was buffered under. */
function purgeQueued(
  topic: string,
  queued: (payload: QueuedPayload) => boolean,
  keyOf: (payload: QueuedPayload) => string,
) {
  for (const payload of getPayloads({ topic }) ?? []) if (queued(payload)) deleteNotice({ key: keyOf(payload), topic });
}

type ModifyDrawNoticeArgs = {
  drawDefinition?: DrawDefinition;
  structureIds?: string[];
  structureId?: string;
  tournamentId?: string;
  eventId?: string;
};
export function modifyDrawNotice(
  { drawDefinition, tournamentId, structureIds, structureId, eventId }: ModifyDrawNoticeArgs,
  effects = liveNoticeEffects,
) {
  if (!drawDefinition) {
    return { error: MISSING_DRAW_DEFINITION };
  }
  const owner = outcomeWriterIdentity(drawDefinition);
  ({ tournamentId, eventId } = noticeOwner({
    tournamentId: tournamentId ?? owner?.tournamentId,
    eventId: eventId ?? owner?.event?.eventId,
    drawDefinition,
  }));
  structureId ??= structureIds?.length === 1 ? structureIds[0] : owner?.structureId;
  drawUpdatedAt(drawDefinition, structureIds, effects);
  effects.addNotice({
    payload: {
      tournamentId,
      eventId,
      drawDefinition,
      drawId: drawDefinition.drawId,
      structureId,
      // listed only where the notice can be delivered: with no subscriber to the topic the buffer drops it
      structureIds: drawNoticeWanted(effects) ? changedStructureIds(drawDefinition, structureIds, effects) : undefined,
    },
    topic: MODIFY_DRAW_DEFINITION,
    key: heldNoticeKey(drawDefinition.drawId, tournamentId),
  });

  return { ...SUCCESS };
}

type AssignmentNoticeArgs = {
  drawDefinition?: DrawDefinition;
  structure?: Structure;
  tournamentId?: string;
};

/** Each structure owns its seeds (a round robin group among them), so its seed notice is keyed by structure. */
function seedNoticeKey(drawId: string, structureId: string) {
  return `${drawId}|${structureId}`;
}

export function modifySeedAssignmentsNotice({
  drawDefinition,
  tournamentId,
  structure,
  eventId,
}: AssignmentNoticeArgs & { eventId?: string }) {
  const paramsCheck = requireParams({ drawDefinition, structure }, [DRAW_DEFINITION, STRUCTURE]);
  if (paramsCheck.error) return paramsCheck;

  // requireParams checked both objects before any notice reads them.
  const seedAssignments = structure!.seedAssignments;
  const structureId = structure!.structureId;
  const drawId = drawDefinition!.drawId;
  ({ tournamentId, eventId } = noticeOwner({ tournamentId, eventId, drawDefinition }));

  addNotice({
    payload: { tournamentId, eventId, drawId, structureId, seedAssignments },
    topic: MODIFY_SEED_ASSIGNMENTS,
    key: heldNoticeKey(seedNoticeKey(drawId, structureId), tournamentId),
  });
  modifyDrawNotice({
    structureIds: [structureId],
    structureId,
    drawDefinition,
    tournamentId,
    eventId,
  });

  return { ...SUCCESS };
}

export function modifyPositionAssignmentsNotice({
  drawDefinition,
  tournamentId,
  structure,
  event,
  stampOwner = false,
}: AssignmentNoticeArgs & { event?: Pick<Event, 'eventId'>; stampOwner?: boolean }) {
  const paramsCheck = requireParams({ drawDefinition, structure }, [DRAW_DEFINITION, STRUCTURE]);
  if (paramsCheck.error) return paramsCheck;

  // the getter returns `{ positionAssignments }`: the notice carries the array, which every consumer iterates
  const { positionAssignments } = getPositionAssignments({ structure });
  const structureId = structure!.structureId;
  const drawId = drawDefinition!.drawId;
  const owner = outcomeWriterIdentity(drawDefinition);
  const observed = recordAssignmentNotice(drawDefinition!, structureId);
  // A group owns its assignments. modifyDrawNotice stamps the draw and its top-level structures.
  if ((stampOwner || observed) && !drawDefinition!.structures?.includes(structure!)) stampUpdatedAt(structure);
  const resolved = noticeOwner({
    tournamentId: tournamentId ?? owner?.tournamentId,
    eventId: event?.eventId ?? owner?.event?.eventId,
    drawDefinition,
  });
  tournamentId = resolved.tournamentId;
  const eventId = resolved.eventId;

  addNotice({
    topic: MODIFY_POSITION_ASSIGNMENTS,
    payload: {
      positionAssignments,
      tournamentId,
      structureId,
      eventId,
      drawId,
    },
    key: heldNoticeKey(structureId, tournamentId),
  });

  modifyDrawNotice({
    structureIds: [structureId],
    structureId,
    drawDefinition,
    tournamentId,
    eventId,
  });

  return { ...SUCCESS };
}
