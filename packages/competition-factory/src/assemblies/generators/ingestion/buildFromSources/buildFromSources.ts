// Build a TODS tournamentRecord from CFS public-API responses.
//
// Pure-ESM core. No node:fs / process — safe to import from a browser
// bundle (used by `dev.build` in TMX) and from a Node CLI.
//
// Public API
//   classifySource(raw)            -> { kind: 'event-data'|'matchups'|'participants'|'unknown', value }
//   extractEventData(raw)          -> { tournamentInfo?, eventInfo?, drawsData, participants }
//   extractMatchUps(raw)           -> matchUp[]
//   extractParticipants(raw)       -> participant[]
//   buildTournamentRecord({ eventDataDocs, matchUpDocs, participantDocs })
//   buildFromSources(sources)      -> { record, classification, unknownCount }
//
// Wrapper shapes understood
//   { data: { ... } }                                  (GraphQL / REST envelope, peeled recursively)
//   { tournamentPublicEventData: { eventData, participants } }
//   { tournamentMatchUps: { dateMatchUps } }
//   { tournamentParticipants: { participants } }
//   The unwrapped factory shapes are accepted too.

import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { deriveSourceLinks, DerivedLink, SourceDraw, SourceStructure } from './deriveSourceLinks';
import { inferDrawLinks, InferredLink } from '@Query/drawDefinition/inferDrawLinks';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { dehydrateRecordMatchUps } from '@Mutate/tournaments/dehydrate';
import type { HydratedMatchUp, HydratedParticipant, HydratedSide } from '@Types/hydrated';
import type { EventInfo, TournamentInfo } from '@Types/viewTypes';
import type {
  Court,
  DrawDefinition,
  Entry,
  Event,
  MatchUp,
  PositionAssignment,
  Structure,
  TieFormat,
  Tournament,
} from '@Types/tournamentTypes';

// constants
import { AD_HOC, CONTAINER, LADDER, ROUND_OUTCOME, SWISS, WIN_RATIO } from '@Constants/drawDefinitionConstants';
import { ErrorType, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { DISABLE_LINKS } from '@Constants/extensionConstants';

// ------------------------------------------------------------------- types
//
// The BOUNDARY types are deliberately loose. These functions exist to accept data whose shape is
// NOT under this codebase's control — network-tab copies, third-party exports, envelopes that may or
// may not be present. Declaring precise input types would assert a contract the callers cannot honour
// and the code does not rely on; every field is read defensively at the point of use instead.
// Interior structures are typed properly.

export type SourceKind = 'event-data' | 'matchups' | 'participants' | 'unknown';

// The kind literals, named once. sonarjs flags the repetition and it is right to: these are the
// vocabulary the classifier and every consumer agree on, not incidental strings.
const EVENT_DATA: SourceKind = 'event-data';
const MATCHUPS: SourceKind = 'matchups';
const PARTICIPANTS: SourceKind = 'participants';
const UNKNOWN: SourceKind = 'unknown';

export interface ClassifiedSource {
  kind: SourceKind;
  value: unknown;
}

export interface EventDataDoc {
  tournamentInfo?: unknown;
  eventInfo?: unknown;
  drawsData: unknown[];
  participants: unknown[];
}

export interface BuildTournamentRecordArgs {
  eventDataDocs?: unknown[];
  matchUpDocs?: unknown[];
  participantDocs?: unknown[];
  /**
   * Optional collector for matchUps that could not be placed. Passed in rather than returned so this
   * function's shape stays exactly what it was — callers assembling a record by hand are not broken
   * by a new wrapper, and one that wants the report opts in by handing over an array.
   */
  unplaced?: UnplacedMatchUp[];
  /** Optional collector for source structures that could not be built — same opt-in as `unplaced`. */
  unbuilt?: UnbuiltStructure[];
  /** Optional collector for the links derived for each multi-structure draw — same opt-in as `unplaced`. */
  derivedLinks?: DerivedLinksReport[];
}

/** A source structure the assembler could not build, and why. */
export interface UnbuiltStructure {
  drawId?: string;
  structureId?: string;
  structureName?: string;
  reason: string;
  /** Projected container positions whose group could not be recovered. Draw entry memberships are retained. */
  unplacedPositionAssignments?: PositionAssignment[];
}

/** The links given to one rebuilt draw, how each was derived, and anything the source disagreed with. */
export interface DerivedLinksReport {
  drawId?: string;
  derived: DerivedLink[];
  issues: string[];
}

/** A matchUp the assembler could not place, and enough identity to find it in the source. */
export interface UnplacedMatchUp {
  matchUpId?: string;
  eventId?: string;
  drawId?: string;
  /** the structureId it named — which no structure in that draw carries */
  structureId?: string;
  /** why it could not be placed, when its identity alone does not say (a matchUp that names no draw) */
  reason?: string;
}

export interface BuildFromSourcesResult {
  /**
   * INVALID_VALUES when a source holds a single object where a collection is expected (`drawsData`, `participants`,
   * `dateMatchUps`, `matchUps`, `tournamentInfo.eventInfo`). Nothing is assembled from a refused call: `record` is empty and `info` names the field
   * and the source's index.
   */
  error?: ErrorType;
  info?: string;
  /** the assembled tournamentRecord: what the sources held, so its keys (tournamentId among them) may be absent */
  record: Partial<Tournament>;
  /** what each input was taken to be, by index — so a caller can show its work */
  classification: { index: number; kind: SourceKind }[];
  /** inputs that matched no known shape. Reported rather than dropped silently. */
  unknownCount: number;
  /**
   * Links added by `inferDrawLinks` to make reconstructed draws readable, and with what confidence.
   * Empty when nothing needed repair. Never silent: a caller that would rather refuse than repair
   * can inspect this and decide.
   */
  inferredLinks: { drawId?: string; inferred: InferredLink[]; incomplete?: true; issues: string[] }[];
  /**
   * matchUps that named a structure the draw does not contain. Empty in the ordinary case. Reported
   * rather than dropped: a shorter draw with no complaint is the hardest loss to notice.
   */
  unplacedMatchUps: UnplacedMatchUp[];
  /**
   * Source structures that could not be built. Empty in the ordinary case. Every structure of a draw is
   * built — consolations, playoffs, every COMPASS direction — and one that cannot be is reported here.
   */
  unbuiltStructures: UnbuiltStructure[];
  /**
   * For each draw with more than one structure, the links derived for it: from a generated draw of the same
   * `drawType` and size, or for an added playoff from its source structure. `issues` lists every place the
   * source's own record (`loserMatchUpId`, who reached a playoff) disagrees. Links still missing after this are
   * added by `inferDrawLinks` and reported in `inferredLinks`.
   */
  derivedLinks: DerivedLinksReport[];
}

// ----------------------------------------------------------------- wrappers
// Peel single-key envelopes like { data: { ... } } recursively. Network-tab
// copies sometimes include this envelope and sometimes not.
function peelDataEnvelope(raw: unknown): unknown {
  let obj = raw;
  while (isWrappedInData(obj)) {
    obj = obj.data;
  }
  return obj;
}

function isWrappedInData(obj: unknown): obj is { data: unknown } {
  return (
    obj !== null && typeof obj === 'object' && !Array.isArray(obj) && 'data' in obj && Object.keys(obj).length === 1
  );
}

function unwrapKeys(obj: unknown, keys: readonly string[]): unknown {
  if (obj === null || typeof obj !== 'object') return obj;
  for (const k of keys) {
    if (k in obj) return (obj as Record<string, unknown>)[k];
  }
  return obj;
}

// --------------------------------------------------------------- extractors
type ImportedSide = Omit<HydratedSide, 'participant'> & { participant?: Partial<HydratedParticipant> };
type ImportedMatchUp = Omit<Partial<HydratedMatchUp>, 'sides'> & { sides?: ImportedSide[] };
type ImportedEventInfo = Partial<EventInfo> & { matchUpType?: Event['eventType'] };
type ImportedEventData = {
  tournamentInfo?: Partial<TournamentInfo>;
  participants?: Partial<HydratedParticipant>[];
  eventInfo?: ImportedEventInfo;
  drawsData?: SourceDraw[];
};
type MatchUpBucket = {
  name?: string;
  stage?: ImportedMatchUp['stage'];
  stageSequence?: number;
  matchUps: ImportedMatchUp[];
};
type ImportedStructure = Omit<Partial<SourceStructure>, 'structures'> & {
  matchUps?: ImportedMatchUp[];
  structures?: ImportedStructure[];
};
type RebuiltDraw = Pick<SourceDraw, 'drawId' | 'drawName' | 'drawType' | 'matchUpFormat'> & {
  entries: Entry[];
  structures: ImportedStructure[];
  links?: DrawDefinition['links'];
};
type EventsById = Map<string, ReturnType<typeof buildEventScaffold>>;
type EntryInfo = Pick<Entry, 'entryStage' | 'entryStatus'>;

type EventDataEnvelope = Partial<EventDataDoc> & { eventData?: Partial<EventDataDoc> };

// The event data as found: collections are not checked, so buildFromSources can refuse one that is not an array.
function readEventData(raw: unknown): EventDataDoc {
  const root = unwrapKeys(peelDataEnvelope(raw), ['tournamentPublicEventData']) as EventDataEnvelope | undefined;
  const eventDataNode = root?.eventData ?? root;
  return {
    tournamentInfo: eventDataNode?.tournamentInfo,
    eventInfo: eventDataNode?.eventInfo,
    drawsData: eventDataNode?.drawsData ?? [],
    participants: root?.participants ?? eventDataNode?.participants ?? [],
  };
}

// a collection that is not a list (a single object, a malformed source) yields none
const listOnly = (values: unknown): unknown[] => (Array.isArray(values) ? values : []);

/**
 * The event data in a published response. `drawsData` and `participants` are always lists: a source holding anything
 * else there yields an empty list. `buildFromSources` given the same source refuses it with `INVALID_VALUES` and names
 * the field, which is how to learn why.
 */
export function extractEventData(raw: unknown): EventDataDoc {
  const doc = readEventData(raw);
  return { ...doc, drawsData: listOnly(doc.drawsData), participants: listOnly(doc.participants) };
}

// A collection as found in a source, and the field it was found under, so a refusal can name it.
type FoundCollection = { values: unknown; field: string };

function readMatchUps(raw: unknown): FoundCollection {
  const root = unwrapKeys(peelDataEnvelope(raw), ['tournamentMatchUps']) as
    { dateMatchUps?: unknown; matchUps?: unknown } | undefined;
  if (Array.isArray(root)) return { values: root, field: 'matchUps' };
  if (root?.dateMatchUps != null) return { values: root.dateMatchUps, field: 'dateMatchUps' };
  return { values: root?.matchUps ?? [], field: 'matchUps' };
}

function readParticipants(raw: unknown): FoundCollection {
  const root = unwrapKeys(peelDataEnvelope(raw), ['tournamentParticipants']) as { participants?: unknown } | undefined;
  if (Array.isArray(root)) return { values: root, field: 'participants' };
  return { values: root?.participants ?? [], field: 'participants' };
}

/**
 * The matchUps in a published response, always as a list: a source holding anything else yields an empty list.
 * `buildFromSources` given the same source refuses it with `INVALID_VALUES` and names the field.
 */
export function extractMatchUps(raw: unknown): unknown[] {
  return listOnly(readMatchUps(raw).values);
}

/**
 * The participants in a published response, always as a list: a source holding anything else yields an empty list.
 * `buildFromSources` given the same source refuses it with `INVALID_VALUES` and names the field.
 */
export function extractParticipants(raw: unknown): unknown[] {
  return listOnly(readParticipants(raw).values);
}

// --------------------------------------------------------------- classifier
// Sniff a raw object and return what kind of CFS response it looks like.
// Used by `buildFromSources` so callers can pass a heterogeneous array of
// pasted responses without explicit labeling.
export function classifySource(raw: unknown): ClassifiedSource {
  const obj = peelDataEnvelope(raw);
  if (obj === null || typeof obj !== 'object') return { kind: UNKNOWN, value: obj };

  const wrapperKind = classifyByWrapperKey(obj);
  if (wrapperKind) return { kind: wrapperKind, value: obj };

  if (Array.isArray(obj)) return { kind: classifyArrayShape(obj), value: obj };

  return { kind: classifyObjectShape(obj as Record<string, unknown>), value: obj };
}

function classifyByWrapperKey(obj: object) {
  if ('tournamentPublicEventData' in obj) return EVENT_DATA;
  if ('tournamentMatchUps' in obj) return MATCHUPS;
  if ('tournamentParticipants' in obj) return PARTICIPANTS;
  return undefined;
}

function classifyArrayShape(arr: readonly unknown[]) {
  const sample = arr.find((x) => x !== null && typeof x === 'object') as Record<string, unknown> | undefined;
  if (sample?.matchUpId) return MATCHUPS;
  if (sample?.participantId && !sample.eventInfo) return PARTICIPANTS;
  return UNKNOWN;
}

function classifyObjectShape(obj: Record<string, unknown>) {
  // Every unwrapped bag the extractors read is classified as what they read it as. A bare `matchUps` bag is tested
  // last: the factory's getParticipants output carries `matchUps` beside its `participants` and is a participants bag.
  if (obj.dateMatchUps) return MATCHUPS;
  if (obj.eventData) return EVENT_DATA;
  if (obj.tournamentInfo) return EVENT_DATA;
  if (obj.drawsData) return EVENT_DATA;
  if (obj.eventInfo) return EVENT_DATA;
  if (looksLikeParticipantsBag(obj)) return PARTICIPANTS;
  if (obj.matchUps) return MATCHUPS;
  return UNKNOWN;
}

function looksLikeParticipantsBag(obj: Record<string, unknown>) {
  return Boolean(obj.participants) && !obj.eventInfo && !obj.tournamentInfo && !obj.dateMatchUps;
}

// ----------------------------------------------------------------- cleanup
const MONGO_NOISE = new Set(['_id', '__v']);

function stripMongo(obj: unknown): unknown {
  if (Array.isArray(obj)) return obj.map(stripMongo);
  if (obj === null || typeof obj !== 'object') return obj;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(obj)) {
    if (!MONGO_NOISE.has(k)) out[k] = stripMongo((obj as Record<string, unknown>)[k]);
  }
  return out;
}

// MatchUps from CFS carry tons of derived context that does not belong on a
// stored matchUp; strip it so the record round-trips cleanly through factory.
const MATCHUP_CONTEXT_KEYS = new Set([
  'eventDrawsCount',
  'eventId',
  'eventName',
  'tournamentId',
  'drawId',
  'drawName',
  'drawType',
  'endDate',
  'gender',
  'category',
  'createdAt',
  'updatedAt',
  'hasContext',
  'readyToScore',
  'allParticipantsCheckedIn',
  'checkedInParticipantIds',
  'isRoundRobin',
  'roundFactor',
  'roundOfPlay',
  'preFeedRound',
  'feedRound',
  'roundName',
  'abbreviatedRoundName',
  'containerStructureId',
  'structureName',
]);

// What a stored schedule holds and the published schedule carries: placement, court order, when the match was called
// and scored, the assigned officials, annotations and a director's lock. Display names (courtName, venueName) and
// timing estimates are hydration and are left behind.
const SCHEDULE_KEYS = [
  'scheduledDate',
  'scheduledTime',
  'venueId',
  'courtId',
  'courtOrder',
  'timeOrder',
  'calledAt',
  'scoredTime',
  'official',
  'scorekeeper',
  'timekeeper',
  'courtAnnotation',
  'homeParticipantId',
  'timeModifiers',
  'lock',
  'endTime',
  'endDate',
];

function cleanSchedule(sch: Record<string, unknown>) {
  const next: Record<string, unknown> = {};
  for (const k of SCHEDULE_KEYS) {
    // a stated 0 (a court order) is a value; only an absent attribute is left out
    if (sch[k] != null) next[k] = sch[k];
  }
  // allocated courts are published with their venue and court names; the record keeps only their ids
  if (Array.isArray(sch.allocatedCourts))
    next.allocatedCourts = sch.allocatedCourts.map((court: { courtId?: string; venueId?: string }) => ({
      courtId: court?.courtId,
      ...(court?.venueId == null ? {} : { venueId: court.venueId }),
    }));
  return next;
}

function trimSideParticipant(participant: Partial<HydratedParticipant> | null | undefined) {
  if (participant === null || typeof participant !== 'object') return undefined;
  const trimmed: Pick<HydratedParticipant, 'entryStage' | 'entryStatus'> = {};
  if (participant.entryStage) trimmed.entryStage = participant.entryStage;
  if (participant.entryStatus) trimmed.entryStatus = participant.entryStatus;
  return Object.keys(trimmed).length > 0 ? trimmed : null;
}

function cleanMatchUpSide(s: ImportedSide) {
  const ss = { ...s };
  if (!('participant' in ss)) return ss;
  const trimmed = trimSideParticipant(ss.participant);
  if (trimmed) {
    ss.participant = trimmed;
  } else {
    delete ss.participant;
  }
  return ss;
}

function cleanMatchUp(m: ImportedMatchUp) {
  const c = stripMongo(m) as ImportedMatchUp & Record<string, unknown>;
  for (const k of MATCHUP_CONTEXT_KEYS) delete c[k];
  if (Array.isArray(c.sides)) c.sides = c.sides.map(cleanMatchUpSide);
  if (c.schedule !== null && typeof c.schedule === 'object')
    c.schedule = cleanSchedule(c.schedule as Record<string, unknown>);
  return c;
}

// Context fields the factory hydrates onto participants (and onto side
// participants / nested individualParticipants) but that do NOT belong on a
// canonical TODS participant record. Stripped on clean so every source —
// getParticipants, getEventData.participants, side fallbacks — converges on
// the same shape.
const PARTICIPANT_CONTEXT_KEYS = [
  'entryStatus',
  'entryStage',
  'individualParticipants',
  'groupParticipantIds',
  'teamParticipantIds',
  'pairParticipantIds',
  'groups',
  'teams',
];

function cleanParticipant(p: Partial<HydratedParticipant>) {
  const c = stripMongo(p) as Partial<HydratedParticipant> & Record<string, unknown>;
  for (const k of PARTICIPANT_CONTEXT_KEYS) delete c[k];
  if (
    c.participantType === 'INDIVIDUAL' &&
    Array.isArray(c.individualParticipantIds) &&
    c.individualParticipantIds.length === 0
  ) {
    delete c.individualParticipantIds;
  }
  return c;
}

// ------------------------------------------------------ small shared utils
const dateOnly = (s: unknown) => (s ? String(s).split('T')[0] : undefined);

function walkStructures<T extends { structureId?: string }>(
  structures: T[] | undefined,
  fn: (structure: T) => unknown,
) {
  if (!Array.isArray(structures)) return undefined;
  for (const s of structures) {
    fn(s);
    walkStructures((s as T & { structures?: T[] }).structures, fn);
  }
  return undefined;
}

// drawPosition → participantId, collected from the matchUps' sides
type PositionMap = Map<number, string>;

/** A positionAssignment as this module reads and writes it: only the two fields it carries over. */
type PositionAssignmentLike = { drawPosition?: number; participantId?: string };

// Map<drawPosition, participantId> → sorted positionAssignment[]
function positionMapToAssignments(positions: PositionMap) {
  return [...positions.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([drawPosition, participantId]) => ({ drawPosition, participantId }));
}

// Walk a list of matchUps' sides and collect drawPosition → participantId.
// Optionally also accumulates into a passed-in "container" map.
function collectPositionsFromMatchUps(matchUps: ImportedMatchUp[], accumulator?: PositionMap) {
  const positions: PositionMap = new Map();
  for (const m of matchUps) {
    for (const s of m.sides ?? []) {
      if (s.drawPosition != null && s.participantId) {
        positions.set(s.drawPosition, s.participantId);
        accumulator?.set(s.drawPosition, s.participantId);
      }
    }
  }
  return positions;
}

// Bucket a flat matchUp list by its structureId (each group of a RR draw). A matchUp that names no structure has no
// bucket to go in; it is handed to `structureless` so the caller reports it as unplaced rather than losing it.
function bucketMatchUpsByStructure(matchUps: ImportedMatchUp[], structureless?: ImportedMatchUp[]) {
  const byStructure = new Map<string, MatchUpBucket>();
  for (const m of matchUps) {
    if (!m.structureId) {
      structureless?.push(m);
      continue;
    }
    if (!byStructure.has(m.structureId)) {
      byStructure.set(m.structureId, {
        name: m.structureName,
        stage: m.stage,
        stageSequence: m.stageSequence,
        matchUps: [],
      });
    }
    byStructure.get(m.structureId)!.matchUps.push(m);
  }
  return byStructure;
}

function makeGroupStructureNode({
  structureId,
  bucket,
  matchUpFormat,
  structureType,
}: {
  structureId: string;
  bucket: MatchUpBucket;
  matchUpFormat?: string;
  structureType?: string;
}) {
  return {
    structureId,
    structureName: bucket.name,
    structureType: structureType ?? 'ITEM',
    stage: bucket.stage ?? 'MAIN',
    stageSequence: bucket.stageSequence ?? 1,
    matchUpFormat,
    positionAssignments: positionMapToAssignments(collectPositionsFromMatchUps(bucket.matchUps)),
    matchUps: bucket.matchUps.map(cleanMatchUp),
  };
}

// ----------------------------------------------------------- record builders
function buildEventScaffold(info: ImportedEventInfo) {
  return {
    eventId: info.eventId,
    eventName: info.eventName,
    eventType: info.eventType ?? info.matchUpType,
    gender: info.gender,
    category: info.category
      ? stripMongo({
          ageCategoryCode: info.category.ageCategoryCode,
          ballType: info.category.ballType,
          subType: info.category.subType,
          type: info.category.type,
        })
      : undefined,
    matchUpFormat: info.matchUpFormat,
    startDate: dateOnly(info.startDate),
    endDate: dateOnly(info.endDate),
    entries: [] as Entry[],
    drawDefinitions: [] as RebuiltDraw[],
  };
}

function buildTournamentMetadata(eventDataDocs: ImportedEventData[], matchUps: ImportedMatchUp[]) {
  const ti = eventDataDocs.find((d) => d.tournamentInfo)?.tournamentInfo;
  if (ti) {
    return {
      tournamentId: ti.tournamentId,
      tournamentName: ti.tournamentName,
      startDate: dateOnly(ti.startDate),
      endDate: dateOnly(ti.endDate),
      // a tournament states its time zone as localTimeZone; the rebuilt record keeps the same field
      localTimeZone: ti.localTimeZone,
    };
  }
  const sample = matchUps.find((m) => m.tournamentId);
  return sample ? { tournamentId: sample.tournamentId } : {};
}

function buildVenues(eventDataDocs: ImportedEventData[]) {
  const ti = eventDataDocs.find((d) => d.tournamentInfo?.venues?.length)?.tournamentInfo;
  if (!ti) return [];
  return ti.venues!.map((v) =>
    stripMongo({
      venueId: v.venueId,
      venueName: v.venueName,
      venueAbbreviation: v.venueAbbreviation,
      venueOtherIds: v.venueOtherIds,
      addresses: v.addresses,
      courts: (v.courts ?? []).map(toCourtSummary),
    }),
  );
}

function toCourtSummary(c: Partial<Court>) {
  return {
    courtId: c.courtId,
    courtName: c.courtName,
    surfaceCategory: c.surfaceCategory,
    dateAvailability: c.dateAvailability,
    onlineResources: c.onlineResources,
  };
}

function mergeParticipants({
  participantDocs,
  eventDataDocs,
  matchUps,
}: {
  participantDocs: Partial<HydratedParticipant>[][];
  eventDataDocs: ImportedEventData[];
  matchUps: ImportedMatchUp[];
}) {
  const map = new Map<string, Partial<HydratedParticipant>>();
  const add = (p: Partial<HydratedParticipant>) => {
    if (!p?.participantId || map.has(p.participantId)) return;
    map.set(p.participantId, cleanParticipant(p));
  };
  for (const doc of participantDocs) for (const p of doc) add(p);
  for (const ed of eventDataDocs) for (const p of ed.participants ?? []) add(p);
  // Sides from schedule matchUps carry full participant data — use as fallback.
  // For doubles, side.participant is a PAIR with its underlying INDIVIDUALs
  // nested under `individualParticipants`; harvest both so matchups-only mode
  // doesn't silently drop the players. cleanParticipant strips the side
  // context fields uniformly so all sources converge on the same shape.
  for (const m of matchUps) {
    for (const s of m.sides ?? []) {
      const participant = s.participant;
      // A side that names its participant, by participantName or by person, is a participant the draw enters, so it is
      // kept: dropping it would leave that draw entry pointing at nobody.
      if (!s.participantId || !participant || (participant.participantName == null && participant.person == null))
        continue;
      add({ ...participant, participantId: s.participantId });
      for (const individual of participant.individualParticipants ?? []) {
        add(individual);
      }
    }
  }
  return [...map.values()];
}

// ------------------------------------------------ draw definition builders
// Walks `container.roundMatchUps` (object keyed by round) into a flat list.
function collectRoundMatchUps(container: SourceStructure | undefined) {
  const rmu = container?.roundMatchUps;
  if (rmu === null || typeof rmu !== 'object') return [];
  const out: ImportedMatchUp[] = [];
  for (const round of Object.values(rmu)) {
    if (Array.isArray(round)) out.push(...round);
  }
  return out;
}

// Shared core for both draw-definition builders: turn a "bucketed by
// structureId" map into ITEM group structures and a positionAssignment map
// for the parent container.
function buildGroupStructures(
  byStructure: Map<string, MatchUpBucket>,
  matchUpFormat?: string,
  containerId?: string,
  container?: SourceStructure,
) {
  const groupStructures: ReturnType<typeof makeGroupStructureNode>[] = [];
  const containerPositions: PositionMap = new Map();
  for (const [structureId, bucket] of byStructure) {
    collectPositionsFromMatchUps(bucket.matchUps, containerPositions);
    const isSelfReferencingContainer = structureId === containerId;
    const structureType = isSelfReferencingContainer ? (container?.structureType ?? 'ITEM') : 'ITEM';
    groupStructures.push(makeGroupStructureNode({ structureId, bucket, matchUpFormat, structureType }));
  }
  return { groupStructures, containerPositions };
}

// Given a draw from `drawsData`, materialize a proper drawDefinition.
// CFS responses include only the CONTAINER structure with `roundMatchUps`
// keyed by round number; the per-group ITEM structures must be derived
// from the matchUps' own `structureId`s.
function buildDrawDefinitionFromDrawData(draw: SourceDraw, report?: BuildReport, eventId?: string) {
  const structureless: ImportedMatchUp[] = [];
  const drawDefinition = buildDrawStructures(draw, structureless, report);
  for (const m of structureless) report?.unplaced.push({ matchUpId: m?.matchUpId, eventId, drawId: draw.drawId });
  return carrySourceFacts(draw, drawDefinition);
}

function buildDrawStructures(draw: SourceDraw, structureless: ImportedMatchUp[], report?: BuildReport) {
  const drawDefinition: RebuiltDraw = buildFirstStructure(draw, structureless);
  if ((draw.structures?.length ?? 0) < 2) return drawDefinition;

  const builtIds = new Set<string | undefined>();
  walkStructures(drawDefinition.structures, (s) => builtIds.add(s.structureId));
  for (const source of (draw.structures ?? []).slice(1)) {
    const reason = unbuildableReason(source, builtIds);
    if (reason) {
      report?.unbuilt.push({
        drawId: draw.drawId,
        structureId: source?.structureId,
        structureName: source?.structureName,
        reason,
      });
      continue;
    }
    builtIds.add(source.structureId);
    drawDefinition.structures.push(buildSiblingStructure(source, structureless, draw.matchUpFormat));
  }

  const { links, derived, issues } = deriveSourceLinks({ draw });
  if (links.length) drawDefinition.links = links;
  report?.derivedLinks.push({ drawId: draw.drawId, derived, issues });
  return drawDefinition;
}

/**
 * Each structure keeps the `finishingPosition` its source states — and one the source does not state is the one the
 * factory generates. The builders never copied it, so every rebuilt elimination structure lost ROUND_OUTCOME, which is
 * what tells the engine to follow a structure's links round by round: `positionTargets` named no target for a loser,
 * and progression out of the structure was not followed (found 2026-11-06, placing a loser who declined a consolation).
 * Older exports state none at all, so the generators' own rule fills the gap: a round robin (the container and its
 * groups) and an AD_HOC, LADDER or SWISS draw finish by WIN_RATIO; every other structure by ROUND_OUTCOME.
 */
// What a source states about each structure and position, carried onto what is built from it.
function carrySourceFacts(draw: SourceDraw, drawDefinition: RebuiltDraw) {
  carryFinishingPositions(draw, drawDefinition);
  carryDisabledLinks(draw, drawDefinition);
  return drawDefinition;
}

/**
 * A position whose links the source DISABLED stays disabled. An operator who removes a fed participant and seats a BYE
 * (removeDrawPositionAssignment with replaceWithBye) disables that position's links, and the engine then feeds nobody
 * there: it is how a loser who declined a consolation is recorded. Positions are rebuilt from the matchUps' sides,
 * which carry no such marker, so every rebuilt draw lost it and read as a loser dropped between structures (found
 * 2026-11-06 on 2022 public data, where the marker is a legacy extension; first-class or extension, both are read).
 */
function carryDisabledLinks(draw: SourceDraw, drawDefinition: Record<string, any>) {
  type SourceAssignment = { drawPosition?: number; participantId?: string; bye?: boolean };
  const disabled = new Map<string, Map<number, SourceAssignment>>();
  const collect = (structures?: SourceStructure[]) => {
    for (const source of structures ?? []) {
      for (const assignment of (source?.positionAssignments ?? []) as SourceAssignment[]) {
        const isDisabled = firstClassOrExtension({
          element: assignment,
          attribute: 'disableLinks',
          name: DISABLE_LINKS,
        });
        if (!isDisabled || typeof assignment.drawPosition !== 'number') continue;
        if (!disabled.has(source.structureId)) disabled.set(source.structureId, new Map());
        disabled.get(source.structureId)?.set(assignment.drawPosition, assignment);
      }
      collect(source?.structures);
    }
  };
  collect(draw.structures);
  if (!disabled.size) return;
  walkStructures(drawDefinition.structures, (s: Structure) => {
    const positions = disabled.get(s.structureId);
    const assignments = positionAssignmentsOf(s);
    if (!positions || !assignments) return;
    for (const [drawPosition, source] of positions) {
      // Positions are rebuilt from the matchUps' sides, and a BYE side becomes a position only at dehydration: the
      // source's own assignment states it, so it is taken from there.
      let assignment = assignments.find((candidate) => candidate.drawPosition === drawPosition);
      if (!assignment) {
        assignment = {
          drawPosition,
          ...(source.participantId ? { participantId: source.participantId } : {}),
          ...(source.bye ? { bye: true } : {}),
        };
        assignments.push(assignment);
      }
      setFirstClassOrExtension({ element: assignment, attribute: 'disableLinks', name: DISABLE_LINKS, value: true });
    }
    assignments.sort((x, y) => x.drawPosition - y.drawPosition);
  });
}

const WIN_RATIO_DRAW_TYPES = new Set<string>([AD_HOC, LADDER, SWISS]);
type FinishedStructure = {
  structureId: string;
  structureType?: string;
  finishingPosition?: string;
  structures?: FinishedStructure[];
};

function carryFinishingPositions(draw: SourceDraw, drawDefinition: Record<string, any>) {
  const stated = new Map<string, string>();
  const collect = (structures?: SourceStructure[]) => {
    for (const source of structures ?? []) {
      if (source?.structureId && source.finishingPosition) stated.set(source.structureId, source.finishingPosition);
      collect(source?.structures);
    }
  };
  collect(draw.structures);
  const byWinRatio = WIN_RATIO_DRAW_TYPES.has(draw.drawType ?? '');
  const assign = (structures: FinishedStructure[] | undefined, inRoundRobin: boolean) => {
    for (const s of structures ?? []) {
      const roundRobin = inRoundRobin || s.structureType === CONTAINER;
      s.finishingPosition ??= stated.get(s.structureId) ?? (byWinRatio || roundRobin ? WIN_RATIO : ROUND_OUTCOME);
      assign(s.structures, roundRobin);
    }
  };
  assign(drawDefinition.structures, false);
  return drawDefinition;
}

type BuildReport = { unbuilt: UnbuiltStructure[]; derivedLinks: DerivedLinksReport[]; unplaced: UnplacedMatchUp[] };

function unbuildableReason(source: SourceStructure | null | undefined, builtIds: ReadonlySet<string | undefined>) {
  if (source === null || typeof source !== 'object') return 'not a structure';
  if (!source.structureId) return 'no structureId';
  if (builtIds.has(source.structureId)) return 'repeats a structureId already built';
  return undefined;
}

/**
 * Every structure after the first, built from its own `roundMatchUps`. A CONTAINER (the round robin stage of
 * ROUND_ROBIN_WITH_PLAYOFF) derives its groups exactly as a first-structure container does; anything else is
 * one structure holding its own matchUps.
 */
function buildSiblingStructure(source: SourceStructure, structureless: ImportedMatchUp[], drawMatchUpFormat?: string) {
  const matchUpFormat = source.matchUpFormat ?? drawMatchUpFormat;
  const matchUps = collectRoundMatchUps(source);
  if (source.structureType === 'CONTAINER') {
    const { groupStructures, containerPositions } = buildGroupStructures(
      bucketMatchUpsByStructure(matchUps, structureless),
      matchUpFormat,
      source.structureId,
      source,
    );
    return makeContainerNode({
      containerPositionAssignments: preferredContainerPositions(source, containerPositions),
      containerId: source.structureId,
      container: source,
      groupStructures,
      matchUpFormat,
    });
  }
  return {
    structureId: source.structureId,
    structureName: source.structureName,
    structureType: source.structureType ?? 'ITEM',
    stage: source.stage ?? 'MAIN',
    stageSequence: source.stageSequence ?? 1,
    matchUpFormat,
    positionAssignments: positionMapToAssignments(collectPositionsFromMatchUps(matchUps)),
    matchUps: matchUps.map(cleanMatchUp),
  };
}

// The first structure, exactly as it has always been built: for a one-structure draw this IS the draw.
function buildFirstStructure(draw: SourceDraw, structureless: ImportedMatchUp[]) {
  const container = draw.structures?.[0];
  const matchUpFormat = draw.matchUpFormat;
  const allMatchUps = collectRoundMatchUps(container);
  const byStructure = bucketMatchUpsByStructure(allMatchUps, structureless);
  const containerId = container?.structureId;
  const { groupStructures, containerPositions } = buildGroupStructures(
    byStructure,
    matchUpFormat,
    containerId,
    container,
  );
  const containerPositionAssignments = preferredContainerPositions(container, containerPositions);

  if (!container) {
    return makeDrawShell(draw, matchUpFormat, groupStructures);
  }

  const isContainer =
    container.structureType === CONTAINER ||
    (!container.structureType && [...byStructure.keys()].some((id) => id !== containerId));
  const sameAsContainer = byStructure.size === 1 && byStructure.has(containerId!);

  if (sameAsContainer || !isContainer) {
    const node = groupStructures[0] ?? makeEmptyGroupNode(container, containerPositionAssignments, matchUpFormat);
    return makeDrawShell(draw, matchUpFormat, [node]);
  }

  return makeDrawShell(draw, matchUpFormat, [
    makeContainerNode({ container, containerId, matchUpFormat, containerPositionAssignments, groupStructures }),
  ]);
}

function preferredContainerPositions(container: SourceStructure | undefined, fallbackPositions: PositionMap) {
  const sourcePositions = (container?.positionAssignments ?? []).filter((pa) => pa.participantId);
  if (sourcePositions.length > 0) {
    return sourcePositions.map((pa) => ({ drawPosition: pa.drawPosition, participantId: pa.participantId }));
  }
  return positionMapToAssignments(fallbackPositions);
}

function makeEmptyGroupNode(
  container: SourceStructure,
  positionAssignments: PositionAssignmentLike[],
  matchUpFormat: string | undefined,
) {
  return {
    structureId: container.structureId,
    structureName: container.structureName ?? 'Main',
    structureType: container.structureType ?? 'ITEM',
    stage: container.stage ?? 'MAIN',
    stageSequence: container.stageSequence ?? 1,
    matchUpFormat,
    positionAssignments,
    matchUps: [],
  };
}

function makeContainerNode({
  container,
  containerId,
  matchUpFormat,
  containerPositionAssignments,
  groupStructures,
}: {
  container: SourceStructure;
  containerId?: string;
  matchUpFormat?: string;
  containerPositionAssignments: PositionAssignmentLike[];
  groupStructures: ImportedStructure[];
}) {
  return {
    structureId: containerId,
    structureName: container.structureName ?? 'Main',
    structureType: 'CONTAINER',
    stage: container.stage ?? 'MAIN',
    stageSequence: container.stageSequence ?? 1,
    matchUpFormat,
    positionAssignments: containerPositionAssignments,
    structures: groupStructures,
  };
}

function makeDrawShell(draw: SourceDraw, matchUpFormat: string | undefined, structures: ImportedStructure[]) {
  return {
    drawId: draw.drawId,
    drawName: draw.drawName,
    drawType: draw.drawType,
    matchUpFormat,
    entries: [],
    structures,
  };
}

// When we only have schedule matchUps (no drawsData), reconstruct the
// drawDefinition skeleton from matchUp context fields.
function buildDrawDefinitionFromMatchUps(
  drawId: string,
  matchUps: ImportedMatchUp[],
  structureless: ImportedMatchUp[],
) {
  const sample = matchUps[0];
  const matchUpFormat = sample.matchUpFormat;
  const byStructure = bucketMatchUpsByStructure(matchUps, structureless);
  const { groupStructures, containerPositions } = buildGroupStructures(byStructure, matchUpFormat);

  const containerStructureId = sample.containerStructureId;
  const drawShell = {
    drawId,
    drawName: sample.drawName,
    drawType: sample.drawType,
    matchUpFormat,
    entries: [],
  };

  if (containerStructureId && containerStructureId !== sample.structureId) {
    return {
      ...drawShell,
      structures: [
        {
          structureId: containerStructureId,
          structureName: 'Main',
          structureType: 'CONTAINER',
          stage: 'MAIN',
          stageSequence: 1,
          matchUpFormat,
          positionAssignments: positionMapToAssignments(containerPositions),
          structures: groupStructures,
        },
      ],
    };
  }
  return { ...drawShell, structures: groupStructures };
}

/**
 * Returns the matchUps it could NOT place.
 *
 * `insertMatchUpIntoStructure` reports whether it found a home; this used to compute that result and
 * discard it, so a matchUp whose `structureId` names no structure in the draw vanished with nothing
 * said. That is the hardest kind of loss to notice — no error, no empty structure, and a matchUp
 * count that still looks plausible. The draw is simply smaller than it should be.
 *
 * Deliberately does NOT invent a structure to hold them: that would trade a silent drop for a silent
 * fabrication, which is no better and harder to unpick later. The module's convention is to report
 * what it could not handle (`unknownCount`, `inferredLinks`); this now follows it.
 */
function augmentDrawWithMatchUps(drawDef: RebuiltDraw, matchUps: ImportedMatchUp[]): ImportedMatchUp[] {
  const seen = collectSeenMatchUpIds(drawDef);
  const unplaced: ImportedMatchUp[] = [];
  for (const m of matchUps) {
    if (seen.has(m.matchUpId)) continue;
    if (insertMatchUpIntoStructure(drawDef, m)) {
      seen.add(m.matchUpId);
    } else {
      unplaced.push(m);
    }
  }
  return unplaced;
}

function collectSeenMatchUpIds(drawDef: RebuiltDraw) {
  const seen = new Set<string | undefined>();
  walkStructures(drawDef.structures, (s) => {
    for (const m of s.matchUps ?? []) seen.add(m.matchUpId);
  });
  return seen;
}

function insertMatchUpIntoStructure(drawDef: RebuiltDraw, m: ImportedMatchUp) {
  let placed = false;
  walkStructures(drawDef.structures, (s) => {
    if (placed || s.structureType === CONTAINER || s.structureId !== m.structureId) return undefined;
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- retain the imported matchUps fallback
    if (!s.matchUps) s.matchUps = [];
    s.matchUps.push(cleanMatchUp(m));
    placed = true;
    return undefined;
  });
  return placed;
}

// ----------------------------------------------------------- event building
function buildEvents({
  eventDataDocs,
  matchUps,
  unplaced,
  unbuilt,
  derivedLinks,
}: {
  eventDataDocs: ImportedEventData[];
  matchUps: ImportedMatchUp[];
  unplaced?: UnplacedMatchUp[];
  unbuilt?: UnbuiltStructure[];
  derivedLinks?: DerivedLinksReport[];
}) {
  const events: EventsById = new Map();
  seedEventsFromTournamentInfo(events, eventDataDocs);
  const report: BuildReport = { unbuilt: [], derivedLinks: [], unplaced: [] };
  ingestDrawsDataIntoEvents(events, eventDataDocs, report);
  unbuilt?.push(...report.unbuilt);
  derivedLinks?.push(...report.derivedLinks);
  unplaced?.push(...report.unplaced);
  if (matchUps.length > 0) {
    // NOT `unplaced?.push(...ingest(...))` — optional chaining short-circuits the WHOLE expression,
    // so with no collector the ingest itself never runs and every matchUp silently disappears. The
    // ported contract suite caught it immediately, which is the argument for porting the tests with
    // the code.
    const unplacedHere = ingestMatchUpsIntoEvents(events, matchUps);
    if (unplaced) unplaced.push(...unplacedHere);
  }
  for (const event of events.values()) {
    for (const drawDef of event.drawDefinitions) {
      deriveDrawEntries(drawDef);
      finishContainerPositions(drawDef as DrawDefinition, unbuilt);
    }
    deriveEventEntries(event);
  }
  return [...events.values()];
}

function seedEventsFromTournamentInfo(events: EventsById, eventDataDocs: ImportedEventData[]) {
  for (const ed of eventDataDocs) {
    // buildFromSources refuses a single object here; the guard keeps a hand-assembled call from iterating one
    const eiArr = Array.isArray(ed.tournamentInfo?.eventInfo) ? ed.tournamentInfo.eventInfo : [];
    for (const info of eiArr) {
      if (info?.eventId && !events.has(info.eventId)) {
        events.set(info.eventId, buildEventScaffold(info));
      }
    }
  }
}

function ingestDrawsDataIntoEvents(events: EventsById, eventDataDocs: ImportedEventData[], report: BuildReport) {
  for (const ed of eventDataDocs) {
    const info = ed.eventInfo;
    if (!info?.eventId) continue;
    if (!events.has(info.eventId)) events.set(info.eventId, buildEventScaffold(info));
    const event = events.get(info.eventId)!;
    for (const draw of ed.drawsData ?? []) {
      if (!draw?.drawId) continue;
      if (!event.drawDefinitions.some((d) => d.drawId === draw.drawId)) {
        event.drawDefinitions.push(buildDrawDefinitionFromDrawData(draw, report, info.eventId));
      }
    }
  }
}

function ingestMatchUpsIntoEvents(events: EventsById, matchUps: ImportedMatchUp[]): UnplacedMatchUp[] {
  const { byEvent, eventless, drawless } = groupMatchUpsByEventAndDraw(matchUps);
  const unplaced: UnplacedMatchUp[] = eventless.map((m) => ({
    matchUpId: m?.matchUpId,
    drawId: m?.drawId,
    structureId: m?.structureId,
  }));
  for (const m of drawless) {
    unplaced.push({ matchUpId: m?.matchUpId, eventId: m?.eventId, structureId: m?.structureId, reason: 'no drawId' });
  }
  for (const [eventId, drawMap] of byEvent) {
    const event = ensureEvent(events, eventId, drawMap);
    for (const [drawId, mList] of drawMap) {
      const existing = event.drawDefinitions.find((d) => d.drawId === drawId);
      if (existing) {
        for (const m of augmentDrawWithMatchUps(existing, mList)) {
          unplaced.push({ matchUpId: m?.matchUpId, eventId, drawId, structureId: m?.structureId });
        }
      } else {
        const structureless: ImportedMatchUp[] = [];
        event.drawDefinitions.push(buildDrawDefinitionFromMatchUps(drawId, mList, structureless));
        for (const m of structureless) unplaced.push({ matchUpId: m?.matchUpId, eventId, drawId });
      }
    }
  }
  return unplaced;
}

// A matchUp that names no event, or no draw, has nowhere to go; it is returned in `eventless` or `drawless` to be
// reported as unplaced. No draw id is invented for it: a draw built under a made-up id would be a fabrication.
function groupMatchUpsByEventAndDraw(matchUps: ImportedMatchUp[]) {
  const byEvent = new Map<string, Map<string, ImportedMatchUp[]>>();
  const eventless: ImportedMatchUp[] = [];
  const drawless: ImportedMatchUp[] = [];
  for (const m of matchUps) {
    if (!m.eventId) {
      eventless.push(m);
      continue;
    }
    if (!m.drawId) {
      drawless.push(m);
      continue;
    }
    if (!byEvent.has(m.eventId)) byEvent.set(m.eventId, new Map());
    const drawMap = byEvent.get(m.eventId)!;
    if (!drawMap.has(m.drawId)) drawMap.set(m.drawId, []);
    drawMap.get(m.drawId)!.push(m);
  }
  return { byEvent, eventless, drawless };
}

function ensureEvent(events: EventsById, eventId: string, drawMap: Map<string, ImportedMatchUp[]>) {
  if (events.has(eventId)) return events.get(eventId)!;
  const sample = [...drawMap.values()][0][0];
  const scaffold = buildEventScaffold({
    eventId,
    eventName: sample.eventName,
    eventType: sample.matchUpType,
    gender: sample.gender,
    category: sample.category,
    endDate: sample.endDate,
    matchUpFormat: sample.matchUpFormat,
  });
  events.set(eventId, scaffold);
  return scaffold;
}

const DEFAULT_ENTRY_INFO: EntryInfo = { entryStage: 'MAIN', entryStatus: 'DIRECT_ACCEPTANCE' };

// Populate drawDef.entries from this draw's positionAssignments, using side
// participants as the source for entryStage/entryStatus. Required so the
// factory's getParticipants query can resolve per-draw entries without
// crashing on missing arrays.
function deriveDrawEntries(drawDef: RebuiltDraw) {
  const entryInfo = collectEntryInfoFromDrawSides(drawDef);
  const positioned = selectPositionsForDraw(drawDef).map((pa: PositionAssignmentLike) => pa.participantId);
  const seen = new Set<string>();
  for (const participantId of [...positioned, ...unpositionedSideParticipantIds(drawDef as DrawDefinition)]) {
    if (!participantId || seen.has(participantId)) continue;
    seen.add(participantId);
    const info = entryInfo.get(participantId) ?? DEFAULT_ENTRY_INFO;
    drawDef.entries.push({ participantId, ...info });
  }
}

/**
 * A published container projects its groups' positions as one list. The assembler uses this ordering for
 * draw entries. A stored CODES container holds only groups. Keep any position the groups cannot account
 * for in the import report so its source id, position and attributes can be recovered.
 */
function finishContainerPositions(draw: DrawDefinition, unbuilt?: UnbuiltStructure[]) {
  walkStructures(draw.structures, (structure: Structure) => {
    if (structure.structureType !== CONTAINER) return;
    const projected = positionAssignmentsOf(structure);
    if (!projected) return;
    const children = new Map<number, PositionAssignment[]>();
    walkStructures(structure.structures, (child: Structure) => {
      if (child.structureType === CONTAINER) return;
      for (const position of positionAssignmentsOf(child) ?? []) {
        const at = children.get(position.drawPosition) ?? [];
        at.push(position);
        children.set(position.drawPosition, at);
      }
    });
    const unresolved = projected.filter(
      (position) =>
        !children
          .get(position.drawPosition)
          ?.some((child) => Object.entries(position).every(([key, value]) => Reflect.get(child, key) === value)),
    );
    // The lower-level record-only API has no place to return the missing group information.
    // Keep its ambiguous source data available for explicit migration and review.
    if (unresolved.length && !unbuilt) return;
    if (unresolved.length)
      unbuilt?.push({
        drawId: draw.drawId,
        structureId: structure.structureId,
        structureName: structure.structureName,
        reason: 'container positions could not be attributed to a group',
        unplacedPositionAssignments: unresolved,
      });
    Reflect.deleteProperty(structure, 'positionAssignments');
  });
}

// An AD_HOC structure positions nobody: its participants are on its matchUps' sides, so an entry list read from
// positionAssignments alone left every rebuilt AD_HOC draw with NO entries. Only a structure that positions no
// participant is read this way — elsewhere the sides repeat the positions, and a TEAM draw's collection matchUps
// (tieMatchUps, not read here) carry individuals who are not the draw's entries.
function unpositionedSideParticipantIds(drawDef: { structures?: Structure[] }): string[] {
  const participantIds: string[] = [];
  walkStructures(drawDef.structures, (s: Structure) => {
    if ((positionAssignmentsOf(s) ?? []).some((pa) => pa.participantId)) return;
    for (const m of matchUpsOf(s) ?? []) {
      for (const side of m.sides ?? []) if (side.participantId) participantIds.push(side.participantId);
    }
  });
  return participantIds;
}

function deriveEventEntries(event: ReturnType<typeof buildEventScaffold>) {
  const seen = new Set();
  for (const dd of event.drawDefinitions) {
    for (const entry of dd.entries ?? []) {
      if (!entry.participantId || seen.has(entry.participantId)) continue;
      seen.add(entry.participantId);
      event.entries.push({ ...entry });
    }
  }
}

function collectEntryInfoFromDrawSides(drawDef: RebuiltDraw) {
  const entryInfo = new Map<string, EntryInfo>();
  walkStructures(drawDef.structures, (s) => {
    for (const m of s.matchUps ?? []) {
      for (const side of m.sides ?? []) {
        recordEntryInfo(entryInfo, side);
      }
    }
  });
  return entryInfo;
}

function recordEntryInfo(entryInfo: Map<string, EntryInfo>, side: ImportedSide) {
  if (!side.participantId || !side.participant) return;
  if (entryInfo.has(side.participantId)) return;
  entryInfo.set(side.participantId, {
    entryStage: side.participant.entryStage ?? 'MAIN',
    entryStatus: side.participant.entryStatus ?? 'DIRECT_ACCEPTANCE',
  });
}

// Prefer the CONTAINER's positionAssignments when present (they're the
// canonical "entered into this draw" set); otherwise fall through to whatever
// the ITEM structures contributed.
function selectPositionsForDraw(drawDef: RebuiltDraw) {
  const container: PositionAssignmentLike[] = [];
  const groups: PositionAssignmentLike[] = [];
  walkStructures(drawDef.structures, (s) => {
    const target = s.structureType === 'CONTAINER' ? container : groups;
    target.push(...(s.positionAssignments ?? []));
  });
  return container.length > 0 ? container : groups;
}

// --------------------------------------------------------------- assembly
function dropEmpty<T extends object>(obj: T): Partial<T> {
  for (const k of Object.keys(obj) as (keyof T)[]) {
    const v = obj[k];
    if (v === undefined || (Array.isArray(v) && v.length === 0)) {
      delete obj[k];
    }
  }
  return obj;
}

/**
 * Give every reconstructed draw the links it needs to be READ.
 *
 * This is the reason the module moved into the factory. A drawDefinition rebuilt from sources is
 * assembled from matchUps bucketed by `structureId`; nothing in that input carries links, because
 * links are a property of the draw and the sources are a projection of its matchUps. A draw with two
 * structures and no links is then REFUSED outright by `getDrawData`
 * (`ERR_MISSING_STRUCTURE_LINKS`) — the record still saves and still lists in a calendar, so the
 * failure is invisible until something asks for the draw.
 *
 * Deliberately applied by `buildFromSources` and NOT by `buildTournamentRecord`: the latter keeps
 * its existing behaviour exactly, so a caller assembling a record by hand is not silently altered.
 * Exported so such a caller can opt in.
 *
 * Never silent — every repair is returned, with the confidence `inferDrawLinks` assigned it.
 */
export function repairDrawLinks(record: Partial<Tournament>): BuildFromSourcesResult['inferredLinks'] {
  const report: BuildFromSourcesResult['inferredLinks'] = [];
  for (const event of record?.events ?? []) {
    for (const drawDefinition of event?.drawDefinitions ?? []) {
      const { links, inferred, alreadyLinked, incomplete, issues } = inferDrawLinks({ drawDefinition });
      if (alreadyLinked) continue;
      if (links.length) drawDefinition.links = [...(drawDefinition.links ?? []), ...links];
      report.push({ drawId: drawDefinition.drawId, inferred, issues, ...(incomplete && { incomplete }) });
    }
  }
  return report;
}

// ----------------------------------------------------------------- public
// ------------------------------------------------ TEAM: one tieFormat where the record keeps it
// The sources carry no event- or draw-level tieFormat (getEventData's eventInfo and drawsData have none): the only
// copies are on each tie, so a rebuilt TEAM event stored the whole format once per tie (about 2 KB each; 0.25 MB on a
// 127-tie USTA record). Each draw takes the format most of its ties share, and an event whose draws all share one
// takes it instead, the way a factory-built TEAM event stores it. dehydrateRecordMatchUps then drops every tie's copy
// that equals what it inherits; a tie whose format really differs is not equal, so it keeps its own.
const sortedKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (!value || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(object)
      .sort((a, b) => a.localeCompare(b))
      .map((key) => [key, sortedKeys(object[key])]),
  );
};
const tieFormatKey = (tieFormat: TieFormat): string => JSON.stringify(sortedKeys(tieFormat));

function tiesOf(structures: Structure[] = []): MatchUp[] {
  return structures.flatMap((structure) => [
    ...(matchUpsOf(structure) ?? []).filter((matchUp) => Array.isArray(matchUp.tieMatchUps)),
    ...tiesOf(structuresOf(structure)),
  ]);
}

// the tieFormat most of these ties carry, or undefined when none carries one
function mostCommonTieFormat(ties: MatchUp[]): TieFormat | undefined {
  const counts = new Map<string, { tieFormat: TieFormat; count: number }>();
  for (const { tieFormat } of ties) {
    if (!tieFormat || typeof tieFormat !== 'object') continue;
    const key = tieFormatKey(tieFormat);
    const entry = counts.get(key) ?? { tieFormat, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  let best: { tieFormat: TieFormat; count: number } | undefined;
  for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
  return best?.tieFormat;
}

function liftSharedTieFormats(events: Event[]) {
  for (const event of events) {
    if (event.tieFormat) continue;
    const drawDefinitions = event.drawDefinitions ?? [];
    const drawFormats: TieFormat[] = [];
    for (const drawDefinition of drawDefinitions) {
      const tieFormat = drawDefinition.tieFormat ?? mostCommonTieFormat(tiesOf(drawDefinition.structures));
      if (!tieFormat) continue;
      drawDefinition.tieFormat = tieFormat;
      drawFormats.push(tieFormat);
    }
    const shared = drawFormats.length === drawDefinitions.length && new Set(drawFormats.map(tieFormatKey)).size === 1;
    if (!shared) continue;
    event.tieFormat = drawFormats[0];
    for (const drawDefinition of drawDefinitions) delete drawDefinition.tieFormat;
  }
}

export function buildTournamentRecord({
  eventDataDocs = [],
  matchUpDocs = [],
  participantDocs = [],
  unplaced,
  unbuilt,
  derivedLinks,
}: BuildTournamentRecordArgs = {}): Partial<Tournament> {
  const record: ReturnType<typeof buildTournamentMetadata> & {
    participants?: ReturnType<typeof mergeParticipants>;
    venues?: ReturnType<typeof buildVenues>;
    events?: ReturnType<typeof buildEvents>;
  } = buildTournamentMetadata(eventDataDocs as ImportedEventData[], matchUpDocs as ImportedMatchUp[]);
  const participants = mergeParticipants({ participantDocs, eventDataDocs, matchUps: matchUpDocs } as Parameters<
    typeof mergeParticipants
  >[0]);
  const venues = buildVenues(eventDataDocs as ImportedEventData[]);
  const events =
    eventDataDocs.length > 0 || matchUpDocs.length > 0
      ? buildEvents({ eventDataDocs, matchUps: matchUpDocs, unplaced, unbuilt, derivedLinks } as Parameters<
          typeof buildEvents
        >[0])
      : [];

  if (participants.length > 0) record.participants = participants;
  if (venues.length > 0) record.venues = venues;
  if (events.length > 0) record.events = events;
  liftSharedTieFormats(events as Event[]);
  // Every source matchUp is query output, so hydrated — and a TEAM event is hydrated inside every tie, once per
  // collection matchUp per side. The cleaning above is per source matchUp and never reaches a tie's collections;
  // dehydrating the assembled record does, with the same rules any stored record is held to.
  dehydrateRecordMatchUps(record as Tournament, true);
  return dropEmpty(record) as Partial<Tournament>;
}

// Auto-classifying convenience: pass an array of pasted-from-network-tab
// objects in any combination, get back a tournamentRecord.
//
//   dev.build([eventDataResponse, scheduleResponse])
//   dev.build([{ data: { tournamentPublicEventData: { ... } } }, ...])
//
// Returns { record, classification, unknownCount } so callers can surface
// "I skipped N sources I couldn't classify".
type CollectedSources = { eventDataDocs: EventDataDoc[]; matchUpDocs: unknown[]; participantDocs: unknown[][] };

// Adds one classified source to what is collected. Returns the name of a field that holds a single object where a
// collection is expected: the source is then refused, because the assembler can neither iterate it nor guess whether
// it stands for one item or a truncated list.
function collectSource(kind: SourceKind, value: unknown, collected: CollectedSources): string | undefined {
  if (kind === EVENT_DATA) {
    const doc = readEventData(value);
    if (!Array.isArray(doc.drawsData)) return 'drawsData';
    if (!Array.isArray(doc.participants)) return 'participants';
    const tournamentEvents = (doc.tournamentInfo as { eventInfo?: unknown } | undefined)?.eventInfo;
    if (tournamentEvents != null && !Array.isArray(tournamentEvents)) return 'tournamentInfo.eventInfo';
    collected.eventDataDocs.push(doc);
  } else if (kind === MATCHUPS) {
    const { values, field } = readMatchUps(value);
    if (!Array.isArray(values)) return field;
    collected.matchUpDocs.push(...values);
  } else if (kind === PARTICIPANTS) {
    const { values, field } = readParticipants(value);
    if (!Array.isArray(values)) return field;
    collected.participantDocs.push(values);
  }
  return undefined;
}

export function buildFromSources(sources?: unknown[]): BuildFromSourcesResult {
  const collected: CollectedSources = { eventDataDocs: [], matchUpDocs: [], participantDocs: [] };
  const { eventDataDocs, matchUpDocs, participantDocs } = collected;
  const classification: { index: number; kind: SourceKind }[] = [];
  let unknownCount = 0;

  const length = sources?.length ?? 0;
  for (let i = 0; i < length; i++) {
    const { kind, value } = classifySource(sources![i]);
    classification.push({ index: i, kind });
    if (kind === UNKNOWN) {
      unknownCount += 1;
      continue;
    }
    const refusedField = collectSource(kind, value, collected);
    if (refusedField) {
      return {
        error: INVALID_VALUES,
        info: `${refusedField} must be an array (source ${i})`,
        record: {},
        classification,
        unknownCount,
        inferredLinks: [],
        unplacedMatchUps: [],
        unbuiltStructures: [],
        derivedLinks: [],
      };
    }
  }

  const unplacedMatchUps: UnplacedMatchUp[] = [];
  const unbuiltStructures: UnbuiltStructure[] = [];
  const derivedLinks: DerivedLinksReport[] = [];
  const record = buildTournamentRecord({
    unplaced: unplacedMatchUps,
    unbuilt: unbuiltStructures,
    eventDataDocs,
    participantDocs,
    derivedLinks,
    matchUpDocs,
  });
  // Repair before returning: a reconstructed draw that cannot be read is not a usable result, and
  // the caller should not have to know to ask.
  const inferredLinks = repairDrawLinks(record);
  return { record, classification, unknownCount, inferredLinks, unplacedMatchUps, unbuiltStructures, derivedLinks };
}
