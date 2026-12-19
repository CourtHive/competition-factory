import type { RotatingPartnerSettlement } from './rotatingPartnerSettlement';
import type { RotatingPartnerRoundRecord } from './rotatingPartnerRound';
import type { CompetitionProfile } from './competitionProfile';
import type { competitionFormat } from './competitionFormat';
import type { PresenceAttestation } from './presenceTypes';
import type { CompetitionState } from './competitionPolicyTypes';
import type {
  SchedulingFormatRecoveryTimes,
  SchedulingFormatAverageTimes,
  SchedulingCategoryTimes,
  PolicyDefinitions,
  ScaleAttributes,
  FlightProfile,
  LineUp,
} from './factoryTypes';

export interface Tournament {
  /** the policies this element attaches (CODES first-class; the `appliedPolicies` extension on older records) */
  appliedPolicies?: PolicyDefinitions;
  activeDates?: Date[] | string[]; // dates from startDate to endDate on which the tournament is active
  createdAt?: Date | string;
  endDate?: string;
  events?: Event[];
  extensions?: Extension[];
  // CODES first-class: previously stored as `factory` extension (processor versioning)
  factory?: {
    createdVersion?: string;
    version?: string;
    timeStamp?: number;
    /** the engine defaults the record relies on for the policy types it does not pin (`defaultsHash`) */
    defaultsHash?: string;
  };
  formalName?: string;
  hostCountryCode?: CountryCodeUnion;
  indoorOutdoor?: IndoorOutdoorUnion;
  isMock?: boolean;
  // CODES first-class: previously stored as `linkedTournamentsIds` extension
  // with shape `{tournamentIds: string[]}`; CODES flattens that wrapper away.
  linkedTournamentIds?: string[];
  localTimeZone?: string;
  matchUps?: MatchUp[];
  notes?: string;
  onlineResources?: OnlineResource[];
  parentOrganisationId?: string;
  parentOrganisation?: Organisation;
  participants?: Participant[];
  /**
   * What each finishing position was worth, where an authority publishes ONE ladder for the whole
   * competition rather than one per event. The counterpart to `totalPrizeMoney`, at the same
   * grain: without it a reader can find the total at tournament level but must go to the events
   * for the shape, and for a single-event competition there are no events to go to.
   *
   * NOT an aggregation of `Event.prizeMoneyAwards`. A ladder cannot be summed or merged across
   * events — see `PrizeMoneyAward` — so this holds only what the source itself stated at
   * tournament grain. Where an event carries its own ladder, the event's ladder governs that
   * event; this one never overrides it.
   */
  prizeMoneyAwards?: PrizeMoneyAward[];
  processCodes?: string[];
  promotionalName?: string;
  registrationProfile?: RegistrationProfile;
  /**
   * What a governing body decided about this competition — see `TournamentSanction`.
   * Supersedes the binary `processCodes: ['SANCTIONED']` marker, which cannot express a
   * decision, an authority chain, or what the sanction confers. `processCodes` is left in
   * place for existing consumers.
   */
  sanction?: TournamentSanction;
  /** Additional sanctions where a competition is approved by more than one body. */
  sanctions?: TournamentSanction[];
  // CODES first-class group leaf: previously stored as separate
  // `schedulingProfile`, `scheduleLimits`, and `scheduleTiming` extensions.
  scheduling?: TournamentScheduling;
  season?: string;
  startDate?: string;
  surfaceCategory?: SurfaceCategoryUnion;
  timeItems?: TimeItem[];
  totalPrizeMoney?: PrizeMoney[];
  tournamentCategories?: Category[];
  tournamentGroups?: string[];
  tournamentId: string;
  tournamentLevel?: TournamentLevelUnion;
  tournamentName?: string;
  tournamentOtherIds?: UnifiedTournamentID[];
  tournamentRank?: string;
  /**
   * CODES first-class: the same tournament across its editions — the same value every year it is held, where
   * `tournamentId` is one edition. A ranking that counts only the better of two editions of one tournament (ITF
   * Juniors Reg. 10) reads it from the point awards (`CountingBucket.bestPerSeries`).
   */
  tournamentSeriesId?: string;
  tournamentStatus?: TournamentStatusUnion;
  /**
   * When the competition was cancelled.
   *
   * `TournamentStatusEnum.CANCELLED` says THAT it was; this says when, and `cancellationReason`
   * says why. A discovery surface has to strike a cancelled tournament through rather than drop it,
   * because somebody entered it and needs to see what happened.
   *
   * Unrelated to `PracticeRegistration.cancelledAt`, which is a different object's own lifecycle.
   */
  cancelledAt?: Date | string;
  cancellationReason?: string;
  tournamentTier?: TierClassification;
  updatedAt?: Date | string;
  venues?: Venue[];
  weekdays?: WeekdayUnion[];
}

// Derived from the canonical tournamentStatuses tuple so the type, the constants, and the
// setTournamentStatus validator share one source of truth (previously the hand-written union
// read 'ABANDONDED' and omitted IN_PROGRESS, which the validator nonetheless accepted).
/** Lifecycle status of a tournament. Values mirror the `tournamentStatuses` tuple. */
export enum TournamentStatusEnum {
  ACTIVE = 'ACTIVE',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  ABANDONED = 'ABANDONED',
  CANCELLED = 'CANCELLED',
}
export type TournamentStatusUnion = `${TournamentStatusEnum}`;

export interface Organisation {
  onlineResources?: OnlineResource[];
  organisationAbbreviation: string;
  parentOrganisationId?: string;
  extensions?: Extension[];
  organisationName: string;
  organisationId: string;
  notes?: string;
  /**
   * What KIND of body this is — a national association, a school, a club.
   *
   * INTRINSIC to the organisation, and deliberately distinct from {@link SanctioningAuthority.role},
   * which is POSITIONAL: what part a body plays in one particular approval chain. A school is a
   * SCHOOL wherever it appears, and may occupy a CLUB-level rung in one federation's hierarchy and
   * no rung at all in another's. Collapsing the two would make a body's identity depend on which
   * chain you happened to read it from.
   *
   * Not a new vocabulary. `organisationType` has been declared in `tournament.schema.json` and
   * documented on the public docs site all along; the TypeScript types were the only one of the
   * three declarations missing it. This closes that gap rather than opening a fourth.
   *
   * Optional and never inferred: an organisation whose type nobody recorded is unknown, not a CLUB.
   */
  organisationType?: OrganisationTypeUnion;
}

/**
 * What kind of body an {@link Organisation} is.
 *
 * Values mirror `OrganisationTypeEnum` in `tournament.schema.json`, which predates this type — the
 * enum is being brought INTO TypeScript, not invented here, so the values are taken as given rather
 * than improved. `OTHER` exists because the list is not exhaustive over every governing structure.
 */
export enum OrganisationTypeEnum {
  NATIONAL_ASSOCIATION = 'NATIONAL_ASSOCIATION',
  SCHOOL = 'SCHOOL',
  SECTION = 'SECTION',
  AREA = 'AREA',
  DISTRICT = 'DISTRICT',
  CLUB = 'CLUB',
  OTHER = 'OTHER',
}
export type OrganisationTypeUnion = `${OrganisationTypeEnum}`;

export interface Event {
  /** the policies this element attaches (CODES first-class; the `appliedPolicies` extension on older records) */
  appliedPolicies?: PolicyDefinitions;
  activeDates?: Date[] | string[]; // dates from startDate to endDate on which the tournament is active
  allowedDrawTypes?: DrawTypeUnion[];
  category?: Category;
  competitionFormat?: competitionFormat;
  createdAt?: Date | string;
  discipline?: DisciplineUnion;
  drawDefinitions?: DrawDefinition[];
  endDate?: string;
  entries?: Entry[];
  eventAbbreviation?: string;
  eventId: string;
  eventLevel?: TournamentLevelUnion;
  eventName?: string;
  /**
   * Prize money offered for this event.
   *
   * The counterpart to `Tournament.totalPrizeMoney`. Its absence was a real gap: `EventProposal`
   * has carried `prizeMoney` all along, so an applicant could propose event-level prize money that
   * activation then dropped for want of anywhere to put it — and the mocks documentation worked
   * around it with an ad-hoc extension.
   */
  prizeMoney?: PrizeMoney[];
  /**
   * What each finishing position in this event was worth — the ladder behind `prizeMoney`.
   *
   * Event grain because that is the grain ladders are published at. A main draw, its qualifying,
   * and a smaller-draw event in the same tournament each carry their own — different rung counts
   * at different draw sizes, none of them derivable from another.
   */
  prizeMoneyAwards?: PrizeMoneyAward[];
  /**
   * Registration windows, fees and entry URL for THIS event, where they differ from the
   * tournament's. Resolve with `getEffectiveRegistrationProfile`, which merges field by field —
   * an event that overrides only `entriesClose` still inherits the tournament's `entryUrl`.
   */
  registrationProfile?: EventRegistration;
  /** how this event accepts entries, and how many — see {@link EventEntryProfile} */
  entryProfile?: EventEntryProfile;
  /**
   * Conditions on WHO may enter this event, beyond what `category` and `gender` express.
   *
   * Where a governing body's level name encodes one — "Level 4 Closed" meaning closed to the
   * section — the grade belongs in `sanction.classification` and the rule belongs here. Welding
   * them into one string makes the grade unsortable and the rule unreadable.
   */
  entryRestrictions?: EntryRestriction[];
  /** when this event was cancelled — the *when* behind a CANCELLED status */
  cancelledAt?: Date | string;
  /** why this event was cancelled, for a consumer that must explain it to an entrant */
  cancellationReason?: string;
  /**
   * Event-grain sanction. Grade is genuinely per-event in several federations — one tournament
   * routinely carries different categories for different age groups — mirroring `eventTier`.
   * Where absent, the tournament's `sanction` applies.
   */
  sanction?: TournamentSanction;
  eventOrder?: number;
  // CODES first-class: this event's identity in OTHER organisations' systems, one entry
  // per organisation. The entry flagged `isOrigin` is the sanctioning source the event
  // came from — its `tournamentId` is that organisation's, NOT the carrying record's.
  eventOtherIds?: UnifiedEventID[];
  eventRank?: string;
  eventTier?: TierClassification;
  eventType?: EventTypeUnion;
  extensions?: Extension[];
  // CODES first-class: previously stored as `flightProfile` extension. Lives on the EVENT only: a draw's flight is
  // the `flights[]` entry whose `drawId` matches it, and the draw carries its `flightNumber`.
  flightProfile?: FlightProfile;
  gender?: GenderUnion;
  indoorOutdoor?: IndoorOutdoorUnion;
  isMock?: boolean;
  links?: DrawLink[];
  matchUpFormat?: string;
  notes?: string;
  processCodes?: string[];
  startDate?: string;
  surfaceCategory?: SurfaceCategoryUnion;
  tennisOfficialIds?: string[];
  tieFormat?: TieFormat;
  tieFormatId?: string;
  tieFormats?: TieFormat[];
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  weekdays?: WeekdayUnion[];
  wheelchairClass?: WheelchairClassUnion;
}

export const DrawTypeEnum = {
  AD_HOC: 'AD_HOC',
  ADAPTIVE: 'ADAPTIVE',
  COMPASS: 'COMPASS',
  CURTIS_CONSOLATION: 'CURTIS_CONSOLATION',
  DOUBLE_ELIMINATION: 'DOUBLE_ELIMINATION',
  FEED_IN: 'FEED_IN',
  FEED_IN_CHAMPIONSHIP: 'FEED_IN_CHAMPIONSHIP',
  FEED_IN_CHAMPIONSHIP_TO_QF: 'FEED_IN_CHAMPIONSHIP_TO_QF',
  FEED_IN_CHAMPIONSHIP_TO_R16: 'FEED_IN_CHAMPIONSHIP_TO_R16',
  FEED_IN_CHAMPIONSHIP_TO_SF: 'FEED_IN_CHAMPIONSHIP_TO_SF',
  FIRST_MATCH_LOSER_CONSOLATION: 'FIRST_MATCH_LOSER_CONSOLATION',
  FIRST_ROUND_LOSER_CONSOLATION: 'FIRST_ROUND_LOSER_CONSOLATION',
  MODIFIED_FEED_IN_CHAMPIONSHIP: 'MODIFIED_FEED_IN_CHAMPIONSHIP',
  LADDER: 'LADDER',
  LUCKY_DRAW: 'LUCKY_DRAW',
  OLYMPIC: 'OLYMPIC',
  OTHER: 'OTHER',
  PAGE_PLAYOFF: 'PAGE_PLAYOFF',
  PLAYOFF: 'PLAYOFF',
  ROUND_ROBIN: 'ROUND_ROBIN',
  ROUND_ROBIN_WITH_PLAYOFF: 'ROUND_ROBIN_WITH_PLAYOFF',
  SINGLE_ELIMINATION: 'SINGLE_ELIMINATION',
  SWISS: 'SWISS',
} as const;

export type DrawTypeUnion = keyof typeof DrawTypeEnum;

export interface Category {
  ageCategoryCode?: string;
  /**
   * How age is reckoned against the category's limits: on the considered date (DATE, the default), by birth year (YEAR:
   * the age reached during that calendar year, as the ITF junior rules), or on the last day of the considered date's
   * month (MONTH, as USTA junior divisions).
   */
  ageReference?: 'DATE' | 'YEAR' | 'MONTH';
  ageMax?: number;
  ageMaxDate?: string;
  ageMin?: number;
  ageMinDate?: string;
  ballType?: BallTypeUnion;
  categoryName?: string;
  categoryType?: string;
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  ratingMax?: number;
  ratingMin?: number;
  ratingType?: string;
  /**
   * Bounds on the SUM of a pair's ratings, for events priced as a combined band —
   * "NTRP 7.0 combined doubles", where a 3.0 and a 4.0 may enter together.
   *
   * Distinct from `ratingMin`/`ratingMax`, which bound an INDIVIDUAL. Modelling a combined event
   * with `ratingMax: 7.0` does not merely lose information, it produces a wrong answer: the
   * individual check rejects the 4.0 half of a legal 3.0 + 4.0 pair. `validateParticipantRating`
   * therefore skips individual rating validation whenever a combined bound is stated, mirroring the
   * skip already applied to combined AGE categories (`ageCategoryCode` matching `C##-##`).
   *
   * Both may legitimately be present: a federation can cap the pair at 7.0 *and* bar anyone above
   * 5.0 individually. Where both are set the individual bounds still apply — the skip is keyed on
   * `ratingType` being absent from the individual pair, not on the combined bound existing. See
   * `validateParticipantRating`.
   *
   * NOT enforced at pair grain yet. Nothing sums a pair's ratings and compares it to these bounds;
   * that belongs at entry time where both partners are known. Stating the bound is what stops the
   * wrong rejection — enforcing it is a later change, deliberately not smuggled in here.
   */
  combinedRatingMax?: number;
  combinedRatingMin?: number;
  subType?: string;
  timeItems?: TimeItem[];
  type?: CategoryUnion;
  updatedAt?: Date | string;
}

export enum BallTypeEnum {
  HIGH_ALTITUDE = 'HIGH_ALTITUDE',
  STAGE1GREEN = 'STAGE1GREEN',
  STAGE2ORANGE = 'STAGE2ORANGE',
  STAGE3RED = 'STAGE3RED',
  T2STANDARD_PRESSURELESS = 'T2STANDARD_PRESSURELESS',
  T2STANDARD_PRESSURISED = 'T2STANDARD_PRESSURISED',
  TYPE1FAST = 'TYPE1FAST',
  TYPE3SLOW = 'TYPE3SLOW',
}
export type BallTypeUnion = `${BallTypeEnum}`;

export interface Extension {
  // Written by `addExtension` whenever `creationTime` is not disabled, and honoured when
  // the caller supplies one. Declared here to match runtime: the field has always been
  // written, but an `Object.assign` bypassed the checker, so the type was silently out of
  // sync for as long as the field existed. Mirrors {@link TimeItem}.
  createdAt?: Date | string;
  description?: string;
  name: string;
  value: unknown;
}

export interface TimeItem {
  createdAt?: Date | string;
  itemDate?: Date | string;
  itemSubTypes?: string[];
  itemType?: string;
  itemValue?: unknown;
}

// OPEN, sport-agnostic vocabulary (see planning/DISCIPLINE_EXTENSIBILITY.md). The `disciplines`
// tuple is the curated KNOWN set (autocompletes, feeds attr-audit typo defense), but the type
// accepts any string so new sports (VOLLEYBALL, PADEL, …) need no factory release. The
// `& {}` on the string arm preserves literal autocomplete for the known values (a bare
// `| string` would collapse the union). Constrain to a whitelist via the `allowedDisciplines`
// policy, and normalize input with `normalizeDiscipline` (@Tools/coercedDiscipline).
/**
 * The KNOWN disciplines. The vocabulary is deliberately OPEN — see
 * planning/DISCIPLINE_EXTENSIBILITY.md — so DisciplineUnion keeps its
 * `| (string & {})` arm and still accepts any string. This enum names the
 * curated set for autocomplete and normalization; it does not close the type.
 */
export enum DisciplineEnum {
  TENNIS = 'TENNIS',
  BEACH_TENNIS = 'BEACH_TENNIS',
  WHEELCHAIR_TENNIS = 'WHEELCHAIR_TENNIS',
  PADEL = 'PADEL',
  PICKLEBALL = 'PICKLEBALL',
  SQUASH = 'SQUASH',
  BADMINTON = 'BADMINTON',
  VOLLEYBALL = 'VOLLEYBALL',
  BEACH_VOLLEYBALL = 'BEACH_VOLLEYBALL',
}
export type DisciplineUnion = `${DisciplineEnum}` | (string & {});
/** How an event category is defined. */
export enum CategoryEnum {
  AGE = 'AGE',
  BOTH = 'BOTH',
  RATING = 'RATING',
}
export type CategoryUnion = `${CategoryEnum}`;

/** `DraftState.status`: tiers made, preferences being collected, every tier resolved */
export type DraftStatusUnion = 'SEEDS_PLACED' | 'COLLECTING_PREFERENCES' | 'COMPLETED';

/** One tier of a draft: its participants, in priority order with the other tiers, and how each was placed */
export interface DraftTier {
  participantIds: string[];
  resolved: boolean;
  /** written when the tier is applied: each participant's draw position and which preference it matched */
  resolutions?: { [participantId: string]: { assignedPosition: number; preferenceMatch: number | null } };
}

/** `drawDefinition.draftState`: a draft draw's tiers, the preferences submitted and, once complete, the report */
export interface DraftState {
  status: DraftStatusUnion;
  structureId: string;
  /** the most preferences a participant may submit */
  preferencesCount: number;
  tierMethod: 'ENTRY_ORDER' | 'RANKING' | 'RATING';
  scaleAttributes?: ScaleAttributes;
  ascending: boolean;
  tiers: DraftTier[];
  /** each participant's preferred draw positions, in order */
  preferences: { [participantId: string]: number[] };
  unassignedDrawPositions: number[];
  /** ISO timestamp, written when the last tier is resolved */
  resolvedAt?: string;
  /** written when the last tier is resolved; `preferenceMatch` is 1 for a first preference, null for none */
  transparencyReport?: {
    participantId: string;
    preferences: number[];
    assignedPosition: number;
    preferenceMatch: number | null;
  }[];
}

export interface DrawDefinition {
  /** the policies this element attaches (CODES first-class; the `appliedPolicies` extension on older records) */
  appliedPolicies?: PolicyDefinitions;
  /** Versioned format configuration; competition lifecycle state is stored separately. */
  competitionProfile?: CompetitionProfile;
  competitionRoster?: string[];
  competitionRounds?: RotatingPartnerRoundRecord[];
  competitionSettlements?: RotatingPartnerSettlement[];
  activeDates?: Date[] | string[]; // dates from startDate to endDate on which the tournament is active
  automated?: boolean;
  competitionFormat?: competitionFormat;
  createdAt?: Date | string;
  drawId: string;
  drawName?: string;
  drawOrder?: number;
  // CODES first-class: this draw's identity in OTHER organisations' systems. The entry
  // flagged `isOrigin` is the system the draw came from. See {@link UnifiedDrawID}.
  drawOtherIds?: UnifiedDrawID[];
  drawRepresentativeIds?: string[];
  drawStatus?: DrawStatusUnion;
  drawType?: DrawTypeUnion;
  endDate?: string;
  entries?: Entry[];
  extensions?: Extension[];
  // the factory version and engine clock of the last write to this draw; written only under `stampScope('modified')`
  factory?: { version?: string; timeStamp?: number };
  // CODES first-class: previously stored as `competitionState` extension
  competitionState?: CompetitionState;
  // CODES first-class: previously stored as `draftState` extension
  draftState?: DraftState;
  // Per-flight ordering number, sourced from the parent event's flightProfile
  // (`flightProfile.flights[].flightNumber`) when a draw was generated as part
  // of a multi-flight event. Optional because legacy + single-flight draws
  // don't carry it. Consumers (TMX draws table/grid) use it for display
  // ordering.
  flightNumber?: number;
  isMock?: boolean;
  // CODES first-class: previously stored as `lineUps` extension; each TEAM participant's lineUp, by its participantId
  lineUps?: { [teamParticipantId: string]: LineUp };
  links?: DrawLink[];
  matchUpFormat?: string;
  matchUps?: MatchUp[];
  matchUpType?: EventTypeUnion;
  notes?: string;
  processCodes?: string[];
  startDate?: string;
  structures?: Structure[];
  tieFormat?: TieFormat;
  tieFormatId?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/** Aggregate play state of a draw. */
export enum DrawStatusEnum {
  COMPLETED = 'COMPLETED',
  IN_PROGRESS = 'IN_PROGRESS',
  TO_BE_PLAYED = 'TO_BE_PLAYED',
}
export type DrawStatusUnion = `${DrawStatusEnum}`;

export interface Entry {
  createdAt?: Date | string;
  entryId?: string;
  entryPosition?: number;
  entryStage?: StageTypeUnion;
  entryStageSequence?: number;
  entryStatus?: EntryStatusUnion;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  participantId: string;
  // CODES first-class: previously stored as `roundTarget` extension on entry
  roundTarget?: number;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  scaleValue?: number;
}

// NOTE: PLAY_OFF (underscore) is a stage type. PLAYOFF (no underscore) is a draw type (see DrawTypeEnum).
export enum StageTypeEnum {
  CONSOLATION = 'CONSOLATION',
  MAIN = 'MAIN',
  PLAY_OFF = 'PLAY_OFF',
  QUALIFYING = 'QUALIFYING',
  VOLUNTARY_CONSOLATION = 'VOLUNTARY_CONSOLATION',
}
export type StageTypeUnion = `${StageTypeEnum}`;

export enum EntryStatusEnum {
  ALTERNATE = 'ALTERNATE',
  CONFIRMED = 'CONFIRMED',
  DIRECT_ACCEPTANCE = 'DIRECT_ACCEPTANCE',
  FEED_IN = 'FEED_IN',
  JUNIOR_EXEMPT = 'JUNIOR_EXEMPT',
  LUCKY_LOSER = 'LUCKY_LOSER',
  ORGANISER_ACCEPTANCE = 'ORGANISER_ACCEPTANCE',
  QUALIFIER = 'QUALIFIER',
  REGISTERED = 'REGISTERED',
  SPECIAL_EXEMPT = 'SPECIAL_EXEMPT',
  UNGROUPED = 'UNGROUPED',
  UNPAIRED = 'UNPAIRED',
  WILDCARD = 'WILDCARD',
  WITHDRAWN = 'WITHDRAWN',
}
export type EntryStatusUnion = `${EntryStatusEnum}`;

/** The fields every draw link carries, whatever it feeds. */
export interface DrawLinkBase {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  linkCondition?: string;
  notes?: string;
  target: DrawLinkTarget;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/** A link that moves the winners or losers of one round of an ELIMINATION source structure, match by match. */
export interface RoundDrawLink extends DrawLinkBase {
  linkType: `${LinkTypeEnum.LOSER}` | `${LinkTypeEnum.WINNER}`;
  source: Omit<DrawLinkSource, 'finishingPositions'> & { roundNumber: number };
}

/**
 * A link that moves participants by their FINISHING POSITION in a round robin: `finishingPositions` names the group
 * places that cross it (`[1]`: every group's winner), decided by tally. Labelled `POSITION`, or `WINNER` (valid,
 * permanently); a reader asks `traversesByFinishingPosition`, never the label alone. A `roundNumber` is
 * allowed and decides nothing (the factory records the groups' final round on a qualifying link).
 */
export interface PositionDrawLink extends DrawLinkBase {
  linkType: `${LinkTypeEnum.POSITION}` | `${LinkTypeEnum.WINNER}`;
  source: DrawLinkSource & { finishingPositions: number[]; roundNumber?: number };
}

/** Reserved qualifying places before the source has been generated. */
export interface PendingQualifyingDrawLink extends DrawLinkBase {
  linkType: `${LinkTypeEnum.POSITION}`;
  source: Omit<DrawLinkSource, 'finishingPositions'> & { roundNumber: 0; qualifyingPositions: number };
  target: DrawLinkTarget & { feedProfile: 'DRAW' };
}

/**
 * A round link names a source `roundNumber`; a position link names `finishingPositions`. `WINNER` labels both, so the
 * label alone does not discriminate: the source structure does (linkTraversal.ts).
 */
export type DrawLink = RoundDrawLink | PositionDrawLink | PendingQualifyingDrawLink;

export enum LinkTypeEnum {
  LOSER = 'LOSER',
  POSITION = 'POSITION',
  WINNER = 'WINNER',
}
export type LinkTypeUnion = `${LinkTypeEnum}`;

export interface DrawLinkSource {
  bestOf?: number;
  createdAt?: Date | string;
  drawId?: string;
  extensions?: Extension[];
  finishingPositions?: number[];
  isMock?: boolean;
  notes?: string;
  rankBy?: string;
  qualifyingPositions?: number;
  remainder?: boolean;
  roundNumber?: number;
  structureId: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export interface DrawLinkTarget {
  createdAt?: Date | string;
  drawId?: string;
  extensions?: Extension[];
  feedProfile: PositioningProfileUnion;
  groupedOrder?: number[];
  isMock?: boolean;
  notes?: string;
  positionInterleave?: Interleave;
  roundNumber: number;
  structureId: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export enum PositioningProfileEnum {
  BOTTOM_UP = 'BOTTOM_UP',
  DRAW = 'DRAW',
  LOSS_POSITION = 'LOSS_POSITION',
  RANDOM = 'RANDOM',
  TOP_DOWN = 'TOP_DOWN',
  WATERFALL = 'WATERFALL',
}
export type PositioningProfileUnion = `${PositioningProfileEnum}`;

/**
 * How much of a nested collection a query returns — shared by `getEventData({ drawsProfile })` and
 * `getDrawData({ structuresProfile })`.
 *
 * `FULL` is the default and the pre-existing behaviour — every draw hydrated through `getDrawData`.
 * `STUBS` emits cheap per-draw metadata only, skipping structure assembly entirely: on a Grand-Slam
 * singles event that is ~15 KB against ~788 KB. The axis is monotone containment
 * (`drawInfo ⊃ structures ⊃ roundMatchUps`), which is why it is one ordinal parameter rather than
 * independent flags.
 */
export enum PayloadProfileEnum {
  FULL = 'FULL',
  STUBS = 'STUBS',
}
export type PayloadProfileUnion = `${PayloadProfileEnum}`;

/**
 * How seeds are distributed across the draw positions of a seed block.
 *
 * `ADJACENT` is a runtime synonym for `CLUSTER` and is honoured wherever `CLUSTER` is
 * (`generateBlockPattern`, `getContainerBlocks`); it is a member here so the union that
 * types `SeedingProfile.positioning` accepts every value the factory actually acts on.
 *
 * Distinct from {@link PositioningProfileEnum}, which is unrelated to seeding.
 */
export enum SeedingProfileEnum {
  ADJACENT = 'ADJACENT',
  CLUSTER = 'CLUSTER',
  SEPARATE = 'SEPARATE',
  WATERFALL = 'WATERFALL',
}
export type SeedingProfileUnion = `${SeedingProfileEnum}`;

export interface Interleave {
  interleave: number;
  offset: number;
}

/**
 * The competition formats an event can take.
 *
 * Was previously a union of `typeof` constants with no enum behind it, which left
 * consumers able to type against EventTypeUnion but unable to reference a member
 * at runtime — the outlier a consumer reported. Now enum-backed like the other 33
 * vocabularies, with the union derived from it.
 */
export enum EventTypeEnum {
  SINGLES = 'SINGLES',
  DOUBLES = 'DOUBLES',
  TEAM = 'TEAM',
  HYBRID = 'HYBRID',
}
export type EventTypeUnion = `${EventTypeEnum}`;

/** Placement attributes a {@link ScheduleLock} can pin. */
export type ScheduleLockAttribute =
  'allocatedCourts' | 'courtId' | 'courtOrder' | 'scheduledDate' | 'scheduledTime' | 'venueId';

/**
 * CODES first-class: a director's declaration that a matchUp's placement is
 * deliberate and must not be moved by bulk or automated scheduling — the
 * marquee match promised centre court at 19:00 surviving a Clear or a
 * re-schedule of the rest of the day.
 *
 * The lock guards PLACEMENT only. `startTime` / `stopTime` / `resumeTime` /
 * `endTime` record actual play and stay writable, or a locked matchUp could
 * never be played. It is also inert once the matchUp reaches a completed
 * status, where completed-status protection already applies.
 *
 * Presence of the object is the lock; `attributes` narrows it to specific
 * placement fields (absent ⇒ the whole placement). Timestamps are
 * caller-supplied — the factory never stamps wall-clock.
 *
 * Unrelated to `tournamentRecord.mutationLocks`, which gate whole methods at
 * tournament grain.
 */
export interface ScheduleLock {
  attributes?: ScheduleLockAttribute[];
  lockedAt?: string;
  lockedBy?: string;
  reason?: string;
}

/**
 * CODES first-class schedule attributes on a matchUp. Each field was
 * historically stored as a `timeItem` of the corresponding `itemType`
 * (SCHEDULED_DATE, ASSIGN_COURT, etc.). In CODES the canonical surface is
 * this object; `timeItems[]` remains the home of `START_TIME / STOP_TIME /
 * RESUME_TIME / END_TIME` because `matchUpDuration()` walks the full
 * ordered history. Derived fields like `startTime`, `endTime`,
 * `milliseconds`, `time`, `venueName`, `courtName`, `isoDateString`, and
 * the recovery-time calculations remain hydration-time outputs and are
 * NOT first-class writable: they are declared on {@link HydratedMatchUpSchedule}.
 */
export interface MatchUpSchedule {
  // a TEAM matchUp's courts (`allocateTeamMatchUpCourts`)
  allocatedCourts?: AllocatedCourt[];
  // CODES 5.0.0 first-class: ISO timestamp captured when the matchUp is
  // deliberately placed on the TMX active strip ("calling the match to court").
  // Distinct from scheduledTime (plan) and START_TIME timeItem (actual start).
  // Cleared only by explicit removal; persists past START_TIME as history.
  calledAt?: string;
  courtAnnotation?: string;
  courtId?: string;
  courtOrder?: number;
  homeParticipantId?: string;
  // CODES 5.0.0 first-class: pins this placement against bulk clears and
  // automated scheduling. See {@link ScheduleLock}. No legacy timeItem mirror.
  lock?: ScheduleLock;
  // participantId of the assigned official
  official?: string;
  // participantId of a nominated scorekeeper for this matchUp (crowd scoring).
  // SCHEDULE.ASSIGNMENT.SCOREKEEPER first-class value; not cleared by rescheduling.
  scorekeeper?: string;
  // participantId of an assigned timekeeper (timed matchUpFormats).
  // SCHEDULE.ASSIGNMENT.TIMEKEEPER first-class value; not cleared by rescheduling.
  timekeeper?: string;
  scheduledDate?: string;
  // sparse: the calendar day (scheduledDate + 1) on which a matchUp's END_TIME
  // falls when the match crossed midnight. Absent ⇒ the end is on scheduledDate.
  endDate?: string;
  scheduledTime?: string;
  // CODES 5.0.0 first-class: ISO timestamp auto-captured the first time a
  // matchUp receives a meaningful score/winningSide. A lightweight proxy for
  // "when did this match actually finish" — useful for analytics on tournament
  // director behavior when no explicit END_TIME timeItem was recorded.
  // Cleared automatically when the score is removed; an actual endTime, when
  // present, supersedes it. No legacy timeItem mirror.
  scoredTime?: string;
  timeModifiers?: string[];
  // first-class: the matchUp's place among the matchUps sharing its scheduled date and time (its time block), a
  // non-negative integer, lowest first; ties keep their existing order. Not a court-grid row (that is courtOrder).
  // Removed by the write that changes the matchUp's scheduledDate or scheduledTime. No legacy timeItem mirror.
  timeOrder?: number;
  venueId?: string;
}

/** One of a TEAM matchUp's allocated courts. */
export interface AllocatedCourt {
  courtId: string;
  venueId?: string;
}

/**
 * The `schedule` of a matchUp as the queries return it with `inContext: true`: the stored {@link MatchUpSchedule}
 * with its timeItem fallbacks read in, plus what hydration derives (`getMatchUpScheduleDetails`). The derived
 * fields are read-only: they are never written into a record.
 */
export interface HydratedMatchUpSchedule extends MatchUpSchedule {
  /** the allocated courts, each with its venue's and its own name */
  allocatedCourts?: (AllocatedCourt & { venueName?: string; courtName?: string })[];
  venueName?: string;
  venueAbbreviation?: string;
  courtName?: string;
  /** the scheduled date and time as an ISO date-time string */
  isoDateString?: string;
  /** the START_TIME timeItem */
  startTime?: string;
  /** the END_TIME timeItem */
  endTime?: string;
  /** the time played, from the START / STOP / RESUME / END timeItems (`matchUpDuration`) */
  milliseconds?: number;
  /** the time played, as `HH:MM:SS` */
  time?: string;
  // with `afterRecoveryTimes`: the format's average and recovery minutes and when recovery ends
  averageMinutes?: number;
  recoveryMinutes?: number;
  timeAfterRecovery?: string;
  dateAfterRecovery?: string;
  typeChangeRecoveryMinutes?: number;
  typeChangeTimeAfterRecovery?: string;
  typeChangeDateAfterRecovery?: string;
  /** with `nextMatchUps`: the matchUpId of a matchUp whose recovery runs past this one's scheduled time */
  scheduleConflict?: string;
}

/**
 * A schedule as the scheduling mutations take it (`addMatchUpScheduleItems`, `bulkScheduleMatchUps`). A schedule
 * read from a hydrated matchUp can be written back as it is: its derived fields are ignored.
 */
export interface MatchUpScheduleItems extends Omit<HydratedMatchUpSchedule, 'allocatedCourts'> {
  /** court ids, or courts as read back from a matchUp; `courtIds` wins when both are given */
  allocatedCourts?: (string | AllocatedCourt)[];
  /** the courts to allocate to a TEAM matchUp */
  courtIds?: string[];
  /** written as a STOP_TIME timeItem */
  stopTime?: string;
  /** written as a RESUME_TIME timeItem */
  resumeTime?: string;
}

/**
 * One proposed matchUp placement inside a {@link ScheduleScenario}. The shape
 * is deliberately identical to a `bulkScheduleMatchUps` `matchUpDetails` entry
 * so that committing a scenario is a direct hand-off to that mutation. An
 * empty `schedule` (with `removePriorValues`) encodes "pull this matchUp off
 * the grid" when the scenario is applied.
 */
export interface ScenarioPlacement {
  tournamentId: string;
  matchUpId: string;
  schedule: MatchUpScheduleItems;
}

/**
 * `tournamentRecord.scheduling`: the tournament's scheduling state. `profile`, `dailyLimits` and `timing` were the
 * `schedulingProfile`, `scheduleLimits` and `scheduleTiming` extensions (read either way); `venueTransits`,
 * `scenarios` and `practice` were always first-class.
 */
export interface TournamentScheduling {
  /** the scheduling profile: which rounds are scheduled on which date at which venue, in order */
  profile?: ScheduleProfileDate[];
  /** the tournament's matchUps-per-day limits for each participant */
  dailyLimits?: TournamentScheduleLimits;
  /** the tournament's own matchUp format timing, consulted before its scheduling policy */
  timing?: TournamentScheduleTiming;
  /** transit between pairs of venues (scheduling-pipeline.md § 3.4): first-class, never a legacy extension */
  venueTransits?: VenueTransitEntry[];
  // Alternate ("contingency") scheduling plans a tournament director builds
  // off the current schedule, cycles through, and can commit as the official
  // schedule (uncompleted matchUps only). Persisted first-class — NEVER a
  // legacy extension, and NEVER emitted to public / arena read surfaces.
  scenarios?: ScheduleScenario[];
  practice?: {
    defaultCapacity?: number | null;
  };
}

/** One date of a scheduling profile: the rounds each venue takes that day, in order. */
export interface ScheduleProfileDate {
  scheduleDate: string;
  venues?: ScheduleProfileVenue[];
}

export interface ScheduleProfileVenue {
  venueId: string;
  rounds?: ScheduleProfileRound[];
}

/** A round (or one segment of it) in a scheduling profile. */
export interface ScheduleProfileRound {
  tournamentId?: string;
  eventId?: string;
  drawId?: string;
  structureId?: string;
  roundNumber?: number;
  roundSegment?: { segmentNumber: number; segmentsCount: number };
  /** 'HH:MM': the earliest time the round may start */
  notBeforeTime?: string;
  /** minutes per scheduling period for this round; a run's own periodLength beats it */
  periodLength?: number;
  /** the round's matchUps, when a profile names them */
  matchUpIds?: string[];
  containerStructureId?: string;
  isRoundRobin?: boolean;
  // display attributes, not read by scheduling
  eventName?: string;
  roundName?: string;
  sortOrder?: number;
}

/** The value of `scheduling.dailyLimits`, as `setMatchUpDailyLimits` writes it. */
export interface TournamentScheduleLimits {
  dailyLimits?: { SINGLES?: number; DOUBLES?: number; TEAM?: number; total?: number };
}

/** The tournament's own format timing, as `modifyMatchUpFormatTiming` writes it: the scheduling policy's shapes. */
export interface TournamentScheduleTiming {
  matchUpAverageTimes?: SchedulingFormatAverageTimes[];
  matchUpRecoveryTimes?: SchedulingFormatRecoveryTimes[];
  overnightTimes?: SchedulingCategoryTimes[];
}

/**
 * A named alternate scheduling plan stored on `tournamentRecord.scheduling.scenarios`.
 * Placements hold resolved matchUp positions only (courts / times / order) — a
 * scenario never re-runs the round-level scheduler. `createdAt` / `updatedAt`
 * are caller-provided ISO strings (factory does not stamp wall-clock, matching
 * the `calledAt` idiom). `basedOnHash` fingerprints the official schedule at
 * authoring time so drift / rebase can be detected before a commit.
 */
export interface ScheduleScenario {
  scenarioId: string;
  scenarioName: string;
  scheduledDates?: string[];
  createdAt?: string;
  updatedAt?: string;
  notes?: string;
  basedOnHash?: string;
  placements: ScenarioPlacement[];
}

/**
 * One element of `MatchUp.matchUpStatusCodes`, as records written before 8.0.0 hold it: a scoring policy code at a
 * side's position (`['', 'DM']`), or the record shape some earlier versions stored. Nothing writes it and nothing
 * reads it to decide behaviour.
 */
export type MatchUpStatusCodeRecord = {
  code?: string | number;
  sideNumber?: number;
  matchUpStatus?: MatchUpStatusUnion;
  previousMatchUpStatus?: MatchUpStatusUnion;
};

/** A scoring policy code, or the record shape an earlier version stored. */
export type MatchUpStatusCodeElement = string | number | MatchUpStatusCodeRecord;

/** The recorded origin of an exit or arrival. Its immediate feeder can be a later matchUp in the draw. */
export type SideExitProvenanceEntry = {
  /** the status this side was given as a result of the upstream exit, e.g. WALKOVER / DEFAULTED */
  matchUpStatus?: MatchUpStatusUnion;
  /** the upstream status that produced it, e.g. DOUBLE_WALKOVER / DOUBLE_DEFAULT / BYE */
  previousMatchUpStatus?: MatchUpStatusUnion;
  /** the matchUp whose exit produced this entry; the identity the unwind lacks today */
  sourceMatchUpId?: string;
};

/** A stored feeder key (a fed seat's draw position, where no feeder exists), or a positional side on an older record or an in-context query. */
export type SideExitProvenance = { [feederOrSide: string]: SideExitProvenanceEntry };

/**
 * `matchUp.delegatedOutcome`: an unofficial outcome from another application, for display before the official
 * result is entered. `setDelegatedOutcome` stores the outcome it is given as it is (deriving the score strings when
 * only `sets` are given), so keys of the caller's own, such as `source`, are kept; read them as `unknown`.
 */
export interface DelegatedOutcome {
  score: Score;
  winningSide?: number;
  matchUpStatus?: MatchUpStatusUnion;
  matchUpFormat?: string;
  /** where the outcome came from */
  source?: string;
  [key: string]: unknown;
}

export interface MatchUp {
  /**
   * CODES first-class: who has presented themselves at the desk for THIS matchUp, previously stored as
   * `CHECK_IN` / `CHECK_OUT` timeItems carrying the participantId as `itemValue`.
   *
   * A COLLECTION, not a scalar — presence is folded from an ordered log and the timeItem representation
   * could carry neither attribution nor a distinction between when a check-in happened and when it was
   * written. Read it through `getCheckedInParticipantIds`, which folds either surface; it is also
   * hydrated onto every in-context matchUp as `checkedInParticipantIds` / `allParticipantsCheckedIn`.
   */
  checkIns?: PresenceAttestation[];
  collectionId?: string;
  collectionPosition?: number;
  createdAt?: Date | string;
  // CODES first-class: previously stored as `delegatedOutcome` extension
  delegatedOutcome?: DelegatedOutcome;
  // CODES first-class: previously stored as `disableAutoCalc` extension (tie matchUp)
  disableAutoCalc?: boolean;
  drawPositions?: number[];
  endDate?: string;
  extensions?: Extension[];
  finishingPositionRange?: MatchUpFinishingPositionRange;
  finishingRound?: number;
  indoorOutdoor?: IndoorOutdoorUnion;
  isMock?: boolean;
  loserMatchUpId?: string;
  matchUpDuration?: string;
  matchUpFormat?: string;
  matchUpId: string;
  matchUpStatus?: MatchUpStatusUnion;
  /**
   * @deprecated Written by factory versions before 8.0.0 only. 8.x never writes it, and removes it from any matchUp a
   * write touches. A record that still holds it is read as it is. Reasons live in {@link MatchUp.sideStatusCodes}
   * (keyed by side) and {@link MatchUp.matchUpStatusCode} (the match); an exit's origin in
   * {@link MatchUp.sideExitProvenance}.
   */
  matchUpStatusCodes?: MatchUpStatusCodeElement[];
  /**
   * The scoring policy's reason code for a result the MATCH did not produce — `OA` abandoned, `OC`
   * cancelled, `OI` incomplete. Nobody is attributed, because nobody won.
   *
   * These are the `nonDirectingMatchUpStatuses`, and components states the rule plainly: they *"resolve
   * nobody… asking who won an abandoned match"* is the wrong question. So a match-level reason gets a
   * match-level home, rather than an index in an array whose index means a side.
   *
   * Side-attributed reasons live in {@link MatchUp.sideStatusCodes}. The two are disjoint by status.
   */
  matchUpStatusCode?: string;
  /**
   * The scoring policy's reason code per SIDE — `{ 2: 'DM' }` for "side 2 defaulted, misconduct".
   *
   * Keyed by `sideNumber`, never positional. A reason is side-attributed whenever a side did the thing:
   * `DEFAULTED`, `WALKOVER`, `RETIRED`, and the `WITHDRAWN` label group, which is not a matchUpStatus at
   * all but arrives as a walkover reason. A double exit attributes BOTH sides.
   *
   * Submitted the same way, keyed: `outcome.sideStatusCodes`. A write that submits no reason keeps the reasons that
   * still describe its result; `outcome.clearStatusCodes` removes them.
   *
   * **Why not on `sideExitProvenance`.** Provenance says where a side CAME FROM, and only the cascade
   * stamps it — `isPropagatedExit` is that presence, so widening it to played results would report every
   * played exit as propagated. Three of the seven statuses with reason codes have no exit provenance to
   * hang from in any case.
   *
   * A scalar per side: the policy models each status as a menu to choose from, the scoring dialog keeps a
   * single reason, and no stored record has ever held two for one side.
   */
  sideStatusCodes?: Record<number, string>;
  matchUpType?: EventTypeUnion;
  notes?: string;
  /** a recording, stream or stats page of THIS matchUp — resources belong to every element, matchUps included */
  onlineResources?: OnlineResource[];
  orderOfFinish?: number;
  processCodes?: string[];
  roundName?: string;
  roundNumber?: number;
  roundPosition?: number;
  // CODES first-class: previously stored as schedule-related timeItems
  schedule?: MatchUpSchedule;
  score?: Score;
  // Exit and arrival receipts keyed on the receiving matchUp. In-context queries resolve each verified feeder to its current side.
  sideExitProvenance?: SideExitProvenance;
  sides?: Side[];
  startDate?: string;
  surfaceCategory?: SurfaceCategoryUnion;
  tieFormat?: TieFormat;
  tieFormatId?: string;
  tieMatchUps?: MatchUp[];
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  winnerMatchUpId?: string;
  winningSide?: number;
}

export interface MatchUpFinishingPositionRange {
  loser: number[];
  winner: number[];
}

// Derived from the canonical indoorOutdoorTypes tuple (mirrors TournamentStatusUnion / DisciplineUnion)
// so the type and venueConstants share one source of truth and attr-audit has a value vocab to guard the
// indoorOutdoor literals (e.g. court.indoorOutdoor === 'INDOOR') against typos.
/** Whether a venue or court is indoors. Mirrors the `indoorOutdoorTypes` tuple. */
export enum IndoorOutdoorEnum {
  INDOOR = 'INDOOR',
  OUTDOOR = 'OUTDOOR',
  MIXED = 'MIXED',
}
export type IndoorOutdoorUnion = `${IndoorOutdoorEnum}`;

export enum MatchUpStatusEnum {
  ABANDONED = 'ABANDONED',
  AWAITING_RESULT = 'AWAITING_RESULT',
  BYE = 'BYE',
  CANCELLED = 'CANCELLED',
  /**
   * A challenge issued by one participant against another and not yet played. Valid ONLY in a
   * LADDER drawType, and enforced as such — see `matchUpStatusScopes`. Unlike every other status
   * here, it describes a fixture a PARTICIPANT created rather than one a draw produced.
   */
  CHALLENGED = 'CHALLENGED',
  COMPLETED = 'COMPLETED',
  DEAD_RUBBER = 'DEAD_RUBBER',
  DEFAULTED = 'DEFAULTED',
  DOUBLE_DEFAULT = 'DOUBLE_DEFAULT',
  DOUBLE_WALKOVER = 'DOUBLE_WALKOVER',
  IN_PROGRESS = 'IN_PROGRESS',
  INCOMPLETE = 'INCOMPLETE',
  NOT_PLAYED = 'NOT_PLAYED',
  RETIRED = 'RETIRED',
  SUSPENDED = 'SUSPENDED',
  TO_BE_PLAYED = 'TO_BE_PLAYED',
  WALKOVER = 'WALKOVER',
}
export type MatchUpStatusUnion = `${MatchUpStatusEnum}`;

export interface Score {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  scoreStringSide1?: string;
  scoreStringSide2?: string;
  /** The current game's points on an in-progress matchUp (e.g. '30'), as live scoring records them. */
  side1PointScore?: number | string;
  side2PointScore?: number | string;
  sets?: Set[];
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export interface Set {
  createdAt?: Date | string;
  extensions?: Extension[];
  games?: Game[];
  isMock?: boolean;
  notes?: string;
  setDuration?: string;
  setFormat?: string;
  setNumber?: number;
  side1PointScore?: number | string;
  side1Score?: number;
  side1TiebreakScore?: number;
  side2PointScore?: number | string;
  side2Score?: number;
  side2TiebreakScore?: number;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  winningSide?: number;
}

export interface Game {
  createdAt?: Date | string;
  extensions?: Extension[];
  gameDuration?: string;
  gameFormat?: string;
  gameNumber?: number;
  isMock?: boolean;
  notes?: string;
  points?: Point[];
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  winningSide?: number;
  winReason?: WinReasonUnion;
}

export interface Point {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  pointDuration?: string;
  pointNumber?: number;
  shots?: Shot[];
  side1Score?: string;
  side2Score?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  winningSide?: number;
  winReason?: WinReasonUnion;
}

export interface Shot {
  bounceAt?: CourtPosition;
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  participantId: string;
  shotDetail?: ShotDetailUnion;
  shotMadeFrom?: CourtPosition;
  shotNumber?: number;
  shotOutcome?: ShotOutcomeUnion;
  shotType?: ShotTypeUnion;
  sideNumber?: number;
  speed?: number;
  spin?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export interface CourtPosition {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  positionName?: CourtPositionUnion;
  timeAtPosition?: Date | string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  x?: number;
  y?: number;
}

export enum CourtPositionEnum {
  BASELINE = 'BASELINE',
  LEFT_SERVICE_COURT = 'LEFT_SERVICE_COURT',
  NET = 'NET',
  RIGHT_SERVICE_COURT = 'RIGHT_SERVICE_COURT',
  SERVICELINE = 'SERVICELINE',
}
export type CourtPositionUnion = `${CourtPositionEnum}`;

export enum ShotDetailEnum {
  DRIVE = 'DRIVE',
  DRIVE_VOLLEY = 'DRIVE_VOLLEY',
  DROP_SHOT = 'DROP_SHOT',
  GROUND_STROKE = 'GROUND_STROKE',
  HALF_VOLLEY = 'HALF_VOLLEY',
  LOB = 'LOB',
  PASSING_SHOT = 'PASSING_SHOT',
  SMASH = 'SMASH',
  TRICK = 'TRICK',
  VOLLEY = 'VOLLEY',
}
export type ShotDetailUnion = `${ShotDetailEnum}`;

export enum ShotOutcomeEnum {
  IN = 'IN',
  LET = 'LET',
  NET = 'NET',
  OUT = 'OUT',
}
export type ShotOutcomeUnion = `${ShotOutcomeEnum}`;

export enum ShotTypeEnum {
  BACKHAND = 'BACKHAND',
  FOREHAND = 'FOREHAND',
  SERVE = 'SERVE',
}
export type ShotTypeUnion = `${ShotTypeEnum}`;

export enum WinReasonEnum {
  ACE = 'ACE',
  DOUBLE_FAULT = 'DOUBLE_FAULT',
  ERROR = 'ERROR',
  FORCED = 'FORCED',
  NET_CORD = 'NET_CORD',
  PENALTY = 'PENALTY',
  UNFORCED = 'UNFORCED',
  WINNER = 'WINNER',
}
export type WinReasonUnion = `${WinReasonEnum}`;

export interface Side {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  lineUp?: TeamCompetitor[];
  notes?: string;
  participantId?: string;
  participant?: Participant;
  sideNumber?: number;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export interface TeamCompetitor {
  collectionAssignments?: CollectionAssignment[];
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  participantId: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export interface Team {
  gender?: GenderUnion;
  homeVenueIds?: string[];
  nativeTeamName?: string;
  otherTeamNames?: string[];
  parentOrganisationId?: string;
  personIds?: string[];
  previousTeamNames?: string[];
  teamId: string;
  teamName?: string;
}

export interface CollectionAssignment {
  collectionId: string;
  collectionPosition: number;
  previousParticipantId?: string;
  substitutionOrder?: number;
}

export enum SurfaceCategoryEnum {
  ARTIFICIAL = 'ARTIFICIAL',
  CARPET = 'CARPET',
  CLAY = 'CLAY',
  GRASS = 'GRASS',
  HARD = 'HARD',
}
export type SurfaceCategoryUnion = `${SurfaceCategoryEnum}`;

/**
 * Where a TEAM matchUp's score comes from.
 *
 * `DERIVED` (the default) computes the tie score from the collection matchUps ("lines"), which is how a
 * scored tie behaves everywhere the lines are entered.
 *
 * `REPORTED` states that the aggregate result is authoritative and the lines are **unpopulated by design**
 * — the publisher reports the team result (3–2, or games) and never the per-line detail. This is a
 * different fact from "the lines have not been entered yet", and consumers need to tell them apart: a
 * REPORTED tie with empty lines is complete, not awaiting data entry.
 *
 * Declared on a {@link TieFormat}, so it resolves hierarchically (matchUp > structure > drawDefinition >
 * event) and a federation that never publishes line detail can state it once on the event.
 */
export enum TieScoreSourceEnum {
  DERIVED = 'DERIVED',
  REPORTED = 'REPORTED',
}
export type TieScoreSourceUnion = `${TieScoreSourceEnum}`;

export interface TieFormat {
  collectionDefinitions: CollectionDefinition[];
  collectionGroups?: CollectionGroup[];
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  scoreSource?: TieScoreSourceUnion;
  tieFormatId?: string;
  tieFormatName?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  winCriteria: WinCriteria;
}

export interface CollectionDefinition {
  collectionValueProfiles?: CollectionValueProfile[];
  collectionGroupNumber?: number;
  category?: Category;
  collectionId: string;
  collectionName?: string;
  collectionOrder?: number;
  collectionValue?: number;
  createdAt?: Date | string;
  extensions?: Extension[];
  gender?: GenderUnion;
  isMock?: boolean;
  matchUpCount?: number;
  matchUpFormat?: string;
  matchUpType?: EventTypeUnion;
  /** Permitted encounter choices; a concrete matchUpType records selection without removing this declaration.
   * Templates omit matchUpType until the collection is resolved for an individual TEAM encounter.
   */
  matchUpTypeOptions?: ('SINGLES' | 'DOUBLES')[];
  matchUpValue?: number;
  notes?: string;
  processCodes?: string[];
  scoreValue?: number;
  setValue?: number;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  winCriteria?: WinCriteria;
}

export interface CollectionValueProfile {
  collectionPosition: number;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  extensions?: Extension[];
  timeItems?: TimeItem[];
  matchUpValue: number;
  isMock?: boolean;
  notes?: string;
}

/**
 * The gender category of a COMPETITION — an event, a category, a draw.
 *
 * Distinct from {@link SexEnum}, which describes a PERSON. The two overlap on
 * F / M / FEMALE / MALE and then diverge deliberately: a competition can be
 * MIXED or ANY, a person cannot; a person can be OTHER, a competition cannot.
 *
 * Both vocabularies are served by the single `genderConstants` object, so
 * `genderConstants.OTHER` is a legitimate `sex` but NOT a legitimate `gender`,
 * and `genderConstants.MIXED` is the reverse. Prefer the enum members over the
 * bucket when you know which dimension you are setting — the union types reject
 * the wrong one at compile time.
 */
export enum GenderEnum {
  FEMALE_ABBR = 'F',
  MIXED_ABBR = 'X',
  MALE_ABBR = 'M',
  ANY_ABBR = 'A',

  FEMALE = 'FEMALE',
  MIXED = 'MIXED',
  MALE = 'MALE',
  ANY = 'ANY',
}
export type GenderUnion = `${GenderEnum}`;

export interface WinCriteria {
  aggregateValue?: boolean;
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  valueGoal: number;
  /**
   * A tieFormat's own winCriteria only: what breaks a level total, read from the one tie. The directives are applied in
   * order and the first to separate the two sides names the winner; a tie they leave level has no winner. `true` is the
   * fixed order lines won, sets won, games won, points won.
   */
  tallyDirectives?: TieTallyDirective[] | true;
}

/**
 * One step in breaking a level tie: a tally measure read from the tie's own lines, higher first unless `reversed`. The
 * same shape as a round robin tally policy's directive, without the fields that scope a group of more than two.
 */
export type TieTallyDirective = {
  attribute: string;
  /** lower is better */
  reversed?: boolean;
  /** a ratio measure with nothing lost: MAX (default) ranks it first, ZERO ranks it as 0, SKIP passes it over */
  zeroDivision?: 'MAX' | 'ZERO' | 'SKIP';
  /** a round robin directive's scope to the tied: the two sides of one tie are all there is, so only `false` is saved */
  idsFilter?: boolean;
};

export interface CollectionGroup {
  createdAt?: Date | string;
  extensions?: Extension[];
  groupName?: string;
  groupNumber: number;
  groupValue?: number;
  isMock?: boolean;
  notes?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  winCriteria?: WinCriteria;
}

/** The fields every structure carries, whether it holds matchUps or other structures. */
export interface StructureBase {
  /** the policies this element attaches (CODES first-class; the `appliedPolicies` extension on older records) */
  appliedPolicies?: PolicyDefinitions;
  competitionFormat?: competitionFormat;
  createdAt?: Date | string;
  extensions?: Extension[];
  finishingPosition?: FinishingPositionUnion;
  isMock?: boolean;
  matchUpFormat?: string;
  matchUpType?: EventTypeUnion;
  notes?: string;
  processCodes?: string[];
  qualifyingRoundNumber?: number;
  roundLimit?: number;
  roundOffset?: number;
  // CODES first-class: previously stored as `roundTarget` extension (qualifying routing)
  roundTarget?: number;
  seedAssignments?: SeedAssignment[];
  seedingProfile?: SeedingProfileUnion;
  seedLimit?: number;
  stage?: StageTypeUnion;
  stageSequence?: number;
  structureAbbreviation?: string;
  structureId: string;
  structureName?: string;
  structureOrder?: number;
  tieFormat?: TieFormat;
  tieFormatId?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/**
 * A structure that holds matchUps: an elimination bracket, a round robin group, an AD_HOC or Swiss round set.
 *
 * `structureType` is optional because stored records mostly omit it: a missing tag denotes an item.
 */
export interface ItemStructure extends StructureBase {
  structureType?: `${StructureTypeEnum.ITEM}`;
  matchUps?: MatchUp[];
  positionAssignments?: PositionAssignment[];
}

/** A structure that holds other structures: a round robin's groups. It carries no matchUps or assignments itself. */
export interface ContainerStructure extends StructureBase {
  structureType: `${StructureTypeEnum.CONTAINER}`;
  structures: Structure[];
}

/**
 * Discriminated by `structureType`: test `structureType === CONTAINER` to reach `structures`, anything else to
 * reach `matchUps` and `positionAssignments`. A missing tag denotes an item.
 */
export type Structure = ItemStructure | ContainerStructure;

export enum FinishingPositionEnum {
  ROUND_OUTCOME = 'ROUND_OUTCOME',
  WIN_RATIO = 'WIN_RATIO',
}
export type FinishingPositionUnion = `${FinishingPositionEnum}`;

export interface TallyResult {
  GEMscore?: number;
  allDefaults?: number;
  defaults?: number;
  /** the participantIds this participant lost to, once per matchUp */
  defeats?: string[];
  gamesLost?: number;
  gamesPct?: number;
  gamesWon?: number;
  groupOrder?: number;
  matchUpsCancelled?: number;
  matchUpsDrawn?: number;
  matchUpsLost?: number;
  matchUpsPct?: number;
  matchUpsWon?: number;
  pointsLost?: number;
  pointsPct?: number;
  pointsWon?: number;
  pressureOrder?: number;
  pressureScores?: number[];
  provisionalOrder?: number;
  rankOrder?: number;
  retirements?: number;
  setsLost?: number;
  setsPct?: number;
  setsWon?: number;
  subOrder?: number;
  standingsPoints?: number;
  tieDoublesLost?: number;
  tieDoublesWon?: number;
  tieMatchUpsLost?: number;
  tieMatchUpsWon?: number;
  tieSinglesLost?: number;
  tieSinglesWon?: number;
  ties?: number;
  /** the participantIds this participant beat, once per matchUp */
  victories?: string[];
  walkovers?: number;
  /** the participantIds this participant drew with, once per matchUp */
  drawnWith?: string[];
  /** a cross-group ordering's values, when the tally policy compares groups */
  crossGroupValues?: number[];
  gamesDiff?: number;
  pointsDiff?: number;
  setsDiff?: number;
  tieMatchUpsPct?: number;
  /** each matchUp's rating variation, for the pressure order */
  ratingVariation?: number[];
  /** matchUps won and lost, as `won/lost` */
  result?: string;
}

export interface PositionAssignment {
  bye?: boolean;
  createdAt?: Date | string;
  // CODES first-class: previously stored as `disableLinks` extension
  disableLinks?: boolean;
  drawPosition: number;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  participantId?: string;
  /**
   * Marks a qualifier: a seat reserved for one, and the qualifier once placed there (the flag stays, e.g. for a 'Q'
   * beside the name). Cleared with the position; travels with the qualifier when positions are swapped.
   */
  qualifier?: boolean;
  // CODES first-class: previously stored as `tally` extension
  tally?: TallyResult;
  // CODES first-class: previously stored as `subOrder` extension
  subOrder?: number;
  /**
   * true when `bye` on this assignment was placed by an exit-propagation cascade rather than by
   * draw generation or by hand. `removeDoubleExit` consults it instead of inferring provenance
   * from topology, and every site that clears `bye` clears this in the same statement.
   *
   * Named to stay clear of the `doubleExitPropagateBye` progression POLICY, which decides whether
   * a cascade should place a BYE at all. This records that one did.
   *
   * First-class rather than an extension because `removeExtensions: true` is a supported option
   * on getState/getTournament — an extension marker is destroyed by a routine deep copy, and its
   * loss would be silent, reverting removal to the inference this replaces.
   */
  byeFromPropagation?: boolean;
  /**
   * A declined consolation: on a BYE placed by hand where a participant a result sent to this seat was removed
   * (`removeDrawPositionAssignment` with `replaceWithBye`), the participant who declined and the matchUp whose result
   * sent them. The decline lapses with that result: clearing it (a reset) removes the BYE and re-enables the seat's
   * links. Absent on a BYE closed before play. Cleared with `bye`.
   */
  declinedParticipantId?: string;
  declinedMatchUpId?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/**
 * WHY a seed exists — the ground on which it was awarded, as distinct from `seedValue`,
 * which says only where it sits in the order.
 *
 * The distinction is load-bearing wherever a governing body permits seeds ABOVE the count its
 * `seedsCountThresholds` allow (see `SeedingPolicy.additionalSeeds`). A seed awarded on a
 * protected ranking is materially different from the seeds around it: it displaced nobody, it is
 * usually bounded per season, and it is the one an appeal will ask about. Without a field for it
 * the fact lives in an operator's head or in free-text `notes`, and a draw sheet, a results feed
 * and an audit each have to guess.
 *
 * `RANKING` is the ordinary case and may be left undefined — an absent basis means "the usual
 * one", not "unknown". Recording it explicitly is nonetheless supported, because a record that
 * states its own basis survives a round trip through a consumer that knows nothing about seeding.
 */
export enum SeedingBasisEnum {
  ORGANISER_DISCRETION = 'ORGANISER_DISCRETION',
  PROTECTED_RANKING = 'PROTECTED_RANKING',
  RANKING = 'RANKING',
  RATING = 'RATING',
}
export type SeedingBasisUnion = `${SeedingBasisEnum}`;

export interface SeedAssignment {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  participantId?: string;
  seedNumber: number;
  /**
   * Why this seed was awarded. See {@link SeedingBasisEnum}. Absent means `RANKING`.
   *
   * First-class rather than an extension for the same reason `byeFromPropagation` is:
   * `removeExtensions: true` is a supported option on getState/getTournament, so an extension
   * marker is destroyed by a routine deep copy and its loss is silent.
   */
  seedingBasis?: SeedingBasisUnion;
  seedValue: number | string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export enum StructureTypeEnum {
  CONTAINER = 'CONTAINER',
  ITEM = 'ITEM',
}
export type StructureTypeUnion = `${StructureTypeEnum}`;

/**
 * Competitive tier classification — federation-specific prestige level.
 * Orthogonal to `tournamentLevel` (organizational scope: LOCAL → INTERNATIONAL).
 *
 * Examples:
 *   { system: 'ITF_JUNIOR', value: '3', numericRank: 3 }
 *   { system: 'ATP', value: '1000', numericRank: 2 }
 *   { system: 'PPA', value: 'Gold', numericRank: 2 }
 *   { system: 'BWF', value: 'Super 500', numericRank: 4 }
 */
/**
 * Movement of a competitor between the tiers of consecutive seasons — promotion and relegation.
 *
 * A league's competitive structure is a lattice of tiers (flights, divisions) that competitors move
 * between from one season to the next. That movement is the leveling signal for a population that
 * often has no individual ratings at all: community-league TEAMs whose members are never enumerated.
 *
 * Derived by comparing two {@link TierClassification}s, so it says only what the evidence supports —
 * `REALIGNED` where the tiers are not comparable, rather than guessing a direction.
 */
export enum TierMovementEnum {
  /** moved to a more prestigious tier */
  PROMOTED = 'PROMOTED',
  /** moved to a less prestigious tier */
  RELEGATED = 'RELEGATED',
  /** same tier in both seasons */
  HELD = 'HELD',
  /** the tier changed but the two are not comparable (different systems, or no level resolvable) */
  REALIGNED = 'REALIGNED',
  /** present in the earlier season, absent from the later one */
  WITHDRAWN = 'WITHDRAWN',
  /** absent from the earlier season, present in the later one */
  ENTERED = 'ENTERED',
}
export type TierMovementUnion = `${TierMovementEnum}`;

export interface TierClassification {
  /** Federation/governing body tier system (e.g. 'ITF_JUNIOR', 'ATP', 'PPA', 'BWF') */
  system: string;
  /** Tier value within the system (e.g. '3', '1000', 'Gold', 'Super 500') */
  value: string;
  /** Optional sortable prestige rank within the system (lower = more prestigious) */
  numericRank?: number;
}

export enum TournamentLevelEnum {
  CLUB = 'CLUB',
  DISTRICT = 'DISTRICT',
  INTERNATIONAL = 'INTERNATIONAL',
  LOCAL = 'LOCAL',
  NATIONAL = 'NATIONAL',
  RECREATIONAL = 'RECREATIONAL',
  REGIONAL = 'REGIONAL',
  ZONAL = 'ZONAL',
}
export type TournamentLevelUnion = `${TournamentLevelEnum}`;

export enum WheelchairClassEnum {
  QUAD = 'QUAD',
  STANDARD = 'STANDARD',
}
export type WheelchairClassUnion = `${WheelchairClassEnum}`;

export enum CountryCodeEnum {
  ABW = 'ABW',
  AFG = 'AFG',
  AGO = 'AGO',
  AIA = 'AIA',
  ALA = 'ALA',
  ALB = 'ALB',
  AND = 'AND',
  ANT = 'ANT',
  ARE = 'ARE',
  ARG = 'ARG',
  ARM = 'ARM',
  ASM = 'ASM',
  ATA = 'ATA',
  ATF = 'ATF',
  ATG = 'ATG',
  AUS = 'AUS',
  AUT = 'AUT',
  AZE = 'AZE',
  BDI = 'BDI',
  BEL = 'BEL',
  BEN = 'BEN',
  BFA = 'BFA',
  BGD = 'BGD',
  BGR = 'BGR',
  BHR = 'BHR',
  BHS = 'BHS',
  BIH = 'BIH',
  BLM = 'BLM',
  BLR = 'BLR',
  BLZ = 'BLZ',
  BMU = 'BMU',
  BOL = 'BOL',
  BRA = 'BRA',
  BRB = 'BRB',
  BRN = 'BRN',
  BTN = 'BTN',
  BVT = 'BVT',
  BWA = 'BWA',
  CAF = 'CAF',
  CAN = 'CAN',
  CCK = 'CCK',
  CGD = 'CGD',
  CHE = 'CHE',
  CHL = 'CHL',
  CHN = 'CHN',
  CIV = 'CIV',
  CMR = 'CMR',
  COD = 'COD',
  COG = 'COG',
  COK = 'COK',
  COL = 'COL',
  COM = 'COM',
  CPV = 'CPV',
  CRI = 'CRI',
  CUB = 'CUB',
  CUW = 'CUW',
  CXR = 'CXR',
  CYM = 'CYM',
  CYP = 'CYP',
  CZE = 'CZE',
  DEU = 'DEU',
  DJI = 'DJI',
  DMA = 'DMA',
  DNK = 'DNK',
  DOM = 'DOM',
  DZA = 'DZA',
  ECU = 'ECU',
  EGY = 'EGY',
  ERI = 'ERI',
  ESE = 'ESE',
  ESH = 'ESH',
  ESP = 'ESP',
  ETH = 'ETH',
  FIN = 'FIN',
  FJI = 'FJI',
  FLK = 'FLK',
  FRA = 'FRA',
  FRO = 'FRO',
  FSM = 'FSM',
  GAB = 'GAB',
  GBR = 'GBR',
  GEO = 'GEO',
  GGY = 'GGY',
  GHA = 'GHA',
  GIB = 'GIB',
  GIN = 'GIN',
  GLP = 'GLP',
  GMB = 'GMB',
  GNB = 'GNB',
  GNQ = 'GNQ',
  GRC = 'GRC',
  GRD = 'GRD',
  GRL = 'GRL',
  GTM = 'GTM',
  GUF = 'GUF',
  GUM = 'GUM',
  GUY = 'GUY',
  HKG = 'HKG',
  HMD = 'HMD',
  HND = 'HND',
  HRV = 'HRV',
  HTI = 'HTI',
  HUN = 'HUN',
  IDN = 'IDN',
  IMN = 'IMN',
  IND = 'IND',
  IOT = 'IOT',
  IRL = 'IRL',
  IRN = 'IRN',
  IRQ = 'IRQ',
  ISL = 'ISL',
  ISR = 'ISR',
  ITA = 'ITA',
  JAM = 'JAM',
  JEY = 'JEY',
  JOR = 'JOR',
  JPN = 'JPN',
  KAZ = 'KAZ',
  KEN = 'KEN',
  KGZ = 'KGZ',
  KHM = 'KHM',
  KIR = 'KIR',
  KNA = 'KNA',
  KOR = 'KOR',
  KOS = 'KOS',
  KWT = 'KWT',
  LAO = 'LAO',
  LBN = 'LBN',
  LBR = 'LBR',
  LBY = 'LBY',
  LCA = 'LCA',
  LIE = 'LIE',
  LKA = 'LKA',
  LSO = 'LSO',
  LTU = 'LTU',
  LUX = 'LUX',
  LVA = 'LVA',
  MAC = 'MAC',
  MAF = 'MAF',
  MAR = 'MAR',
  MCO = 'MCO',
  MDA = 'MDA',
  MDG = 'MDG',
  MDV = 'MDV',
  MEX = 'MEX',
  MHL = 'MHL',
  MKD = 'MKD',
  MLI = 'MLI',
  MLT = 'MLT',
  MMR = 'MMR',
  MNE = 'MNE',
  MNG = 'MNG',
  MNP = 'MNP',
  MOZ = 'MOZ',
  MRT = 'MRT',
  MSR = 'MSR',
  MTQ = 'MTQ',
  MUS = 'MUS',
  MWI = 'MWI',
  MYS = 'MYS',
  MYT = 'MYT',
  NAM = 'NAM',
  NCL = 'NCL',
  NER = 'NER',
  NFK = 'NFK',
  NGA = 'NGA',
  NIC = 'NIC',
  NIU = 'NIU',
  NLD = 'NLD',
  NMP = 'NMP',
  NOR = 'NOR',
  NPL = 'NPL',
  NRU = 'NRU',
  NZL = 'NZL',
  OMN = 'OMN',
  PAK = 'PAK',
  PAN = 'PAN',
  PCN = 'PCN',
  PER = 'PER',
  PHL = 'PHL',
  PLW = 'PLW',
  PNG = 'PNG',
  POL = 'POL',
  PRI = 'PRI',
  PRK = 'PRK',
  PRT = 'PRT',
  PRY = 'PRY',
  PSE = 'PSE',
  PYF = 'PYF',
  QAT = 'QAT',
  REU = 'REU',
  ROU = 'ROU',
  RUS = 'RUS',
  RWA = 'RWA',
  SAU = 'SAU',
  SDN = 'SDN',
  SEN = 'SEN',
  SGP = 'SGP',
  SGS = 'SGS',
  SHN = 'SHN',
  SJM = 'SJM',
  SLB = 'SLB',
  SLE = 'SLE',
  SLV = 'SLV',
  SMR = 'SMR',
  SMX = 'SMX',
  SOM = 'SOM',
  SPM = 'SPM',
  SRB = 'SRB',
  SSD = 'SSD',
  STP = 'STP',
  SUR = 'SUR',
  SVK = 'SVK',
  SVN = 'SVN',
  SWE = 'SWE',
  SWZ = 'SWZ',
  SYC = 'SYC',
  SYR = 'SYR',
  TCA = 'TCA',
  TCD = 'TCD',
  TGO = 'TGO',
  THA = 'THA',
  TJK = 'TJK',
  TKL = 'TKL',
  TKM = 'TKM',
  TLS = 'TLS',
  TON = 'TON',
  TTO = 'TTO',
  TUN = 'TUN',
  TUR = 'TUR',
  TUV = 'TUV',
  TWN = 'TWN',
  TZA = 'TZA',
  UGA = 'UGA',
  UKR = 'UKR',
  UMI = 'UMI',
  URY = 'URY',
  USA = 'USA',
  UZB = 'UZB',
  VAT = 'VAT',
  VCT = 'VCT',
  VEN = 'VEN',
  VGB = 'VGB',
  VIR = 'VIR',
  VNM = 'VNM',
  VUT = 'VUT',
  WLF = 'WLF',
  WSM = 'WSM',
  YEM = 'YEM',
  ZAF = 'ZAF',
  ZMB = 'ZMB',
  ZWE = 'ZWE',
}
export type CountryCodeUnion = `${CountryCodeEnum}`;

export interface OnlineResource {
  createdAt?: Date | string;
  extensions?: Extension[];
  identifier?: string;
  isMock?: boolean;
  name?: string;
  notes?: string;
  provider?: string;
  resourceSubType?: string;
  resourceType?: OnlineResourceTypeUnion;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export enum OnlineResourceTypeEnum {
  EMAIL = 'EMAIL',
  OTHER = 'OTHER',
  SOCIAL_MEDIA = 'SOCIAL_MEDIA',
  URL = 'URL',
}
export type OnlineResourceTypeUnion = `${OnlineResourceTypeEnum}`;

export interface TeamPaletteColor {
  colorId: string;
  value: string;
  name?: string;
  group?: string;
}

export enum TeamColorRoleEnum {
  TEAM_SURFACE = 'team.surface',
  TEAM_TEXT = 'team.text',
  TEAM_ACCENT = 'team.accent',
  SCORE_SURFACE = 'score.surface',
  SCORE_TEXT = 'score.text',
}
export type TeamColorRole = `${TeamColorRoleEnum}`;

/** Portable CODES TEAM palette and provider-authored preferred color roles. */
export interface TeamColors {
  palette: TeamPaletteColor[];
  display?: { roles: Partial<Record<TeamColorRole, string>> };
}

/** A theme marker explicitly uses the renderer/theme fallback; omission inherits. */
export interface TeamPresentation {
  roles?: Partial<Record<TeamColorRole, string | { theme: true }>>;
  teams?: Record<string, { roles: Partial<Record<TeamColorRole, string | { theme: true }>> }>;
}

export interface Participant {
  teamColors?: TeamColors;
  contacts?: Contact[];
  /**
   * Members who hold contact information for this grouping — "who do I call about this group".
   * Only relevant when participantType is TEAM or GROUP, and entirely optional.
   *
   * A POINTER to members rather than contact details copied onto the grouping. A copy is a snapshot:
   * rename the person or change their number and the group keeps advertising the old one. Entries must
   * appear in `individualParticipantIds` — a pointer to a non-member is stale rather than authoritative,
   * so it is rejected on write rather than tolerated on read.
   */
  contactParticipantIds?: string[];
  createdAt?: Date | string;
  extensions?: Extension[];
  homeVenueIds?: string[]; // only releveant when participantType is TEAM
  individualParticipantIds?: string[];
  isMock?: boolean;
  notes?: string;
  onlineResources?: OnlineResource[];
  participantId: string;
  participantName?: string;
  // CODES first-class: this participant's identity in OTHER organisations' systems, one
  // entry per organisation. Unlike `person.personOtherIds` this works for PAIR and TEAM
  // participants, which carry no `person` at all.
  participantOtherIds?: UnifiedParticipantID[];
  participantOtherName?: string;
  participantRole?: ParticipantRoleUnion;
  participantRoleResponsibilities?: string[];
  participantStatus?: ParticipantStatusUnion;
  participantType?: ParticipantTypeUnion;
  penalties?: Penalty[];
  person?: Person;
  personId?: string;
  /**
   * CODES first-class: this participant's tournament-scoped presence history — arrival and departure,
   * previously stored as `SIGN_IN_STATUS` timeItems.
   *
   * A COLLECTION because the history is the value. Nothing signs anybody out at the end of a day, so
   * "is this person here today" is answered by reading the log as of that date, not by taking a latest
   * value — a volunteer who signed in on Thursday reads SIGNED_IN on Sunday otherwise. The derived
   * latest-value answer is still hydrated as `participant.signedIn`.
   */
  presence?: PresenceAttestation[];
  representing?: CountryCodeUnion;
  teamId?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  useOtherName?: boolean;
}

/**
 * Whose number this is.
 *
 * A minor's contact is routinely a parent, a guardian or a travelling chaperone, and a `Contact` could
 * previously carry only a `name` — leaving "Ana Rivas, +33…" ambiguous between the competitor's own
 * mobile and somebody else's. That distinction decides who a director may ring at 9pm.
 *
 * An enum rather than a free string, deliberately. `participantRoleResponsibilities` is the cautionary
 * case: an unvalidated `string[]` that already carries four incompatible dialects in-tree ('Home',
 * 'CLUB', 'SCOREKEEPER', 'Captain'). A vocabulary with no enum becomes several vocabularies.
 *
 * SELF earns its place: without it, "the competitor's own mobile" and "an unlabelled number" are the
 * same state.
 *
 * Note what this is NOT. A parent or guardian is an attribute of a person's contact details, not a
 * Participant. Modelling them as participants would put them inside `addEventEntries` (which gates on
 * participantType and would make them draw-enterable), the tournament's player counts, and rankings
 * ingest — none of which consult `participantRole`.
 */
export enum ContactRelationshipEnum {
  CHAPERONE = 'CHAPERONE',
  EMERGENCY = 'EMERGENCY',
  GUARDIAN = 'GUARDIAN',
  OTHER = 'OTHER',
  PARENT = 'PARENT',
  SELF = 'SELF',
}
export type ContactRelationshipUnion = `${ContactRelationshipEnum}`;

export interface Contact {
  createdAt?: Date | string;
  emailAddress?: string;
  extensions?: Extension[];
  fax?: string;
  isMock?: boolean;
  isPublic?: boolean;
  mobileTelephone?: string;
  name?: string;
  notes?: string;
  /** Whose contact this is — the person themselves, or a parent / guardian / chaperone acting for them. */
  relationship?: ContactRelationshipUnion;
  telephone?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/**
 * The canonical participant-role vocabulary. `src/constants/participantRoleValues.ts` is GENERATED from
 * this enum (`pnpm gen:enum-constants`), so the runtime consts cannot drift from it — they did once, when
 * the const module carried SCOREKEEPER/TIMEKEEPER and this enum did not, leaving two roles that existed at
 * runtime and could not be expressed by any type-safe consumer.
 *
 * Member notes live here rather than beside the consts, because the consts are now generated output.
 */
export enum ParticipantRoleEnum {
  ADMINISTRATION = 'ADMINISTRATION',
  CAPTAIN = 'CAPTAIN',
  COACH = 'COACH',
  COMPETITOR = 'COMPETITOR',
  DIRECTOR = 'DIRECTOR',
  HOSPITALITY = 'HOSPITALITY',
  MEDIA = 'MEDIA',
  /**
   * The umbrella role for doctors / paramedics / on-call medical staff. TRAINER and PHYSIO are
   * deliberately separate members because team rosters distinguish them: a strength-and-conditioning
   * TRAINER runs warm-ups and recovery, a PHYSIO handles rehab and soft-tissue work, and MEDICAL covers
   * the qualified physician overseeing the program. Collapsing them would lose roster-level information
   * the import wizard already carries.
   */
  MEDICAL = 'MEDICAL',
  OFFICIAL = 'OFFICIAL',
  OTHER = 'OTHER',
  PHYSIO = 'PHYSIO',
  /**
   * A participant approved to keep score for matchUps (crowd-scoring nomination). Carried as a primary
   * role for a dedicated scorekeeper, or — more commonly — as a `participantRoleResponsibility` on a
   * competitor/official who may also keep score. Aligns with the existing INTENNSE scorekeeper workflow.
   */
  SCOREKEEPER = 'SCOREKEEPER',
  SECURITY = 'SECURITY',
  STRINGER = 'STRINGER',
  SUPERVISOR = 'SUPERVISOR',
  /**
   * A participant responsible for the match clock. Becomes relevant for timed matchUpFormats (e.g.
   * INTENNSE bolt/serve clocks). Role-only today; a per-matchUp `assignMatchUpTimekeeper` mirrors the
   * scorekeeper mutation when timed formats need a nominated timekeeper.
   */
  TIMEKEEPER = 'TIMEKEEPER',
  TRAINER = 'TRAINER',
  TRANSPORT = 'TRANSPORT',
  VOLUNTEER = 'VOLUNTEER',
}
export type ParticipantRoleUnion = `${ParticipantRoleEnum}`;

export enum ParticipantStatusEnum {
  ACTIVE = 'ACTIVE',
  WITHDRAWN = 'WITHDRAWN',
}
export type ParticipantStatusUnion = `${ParticipantStatusEnum}`;

export enum ParticipantTypeEnum {
  GROUP = 'GROUP',
  INDIVIDUAL = 'INDIVIDUAL',
  PAIR = 'PAIR',
  TEAM = 'TEAM',
}
export type ParticipantTypeUnion = `${ParticipantTypeEnum}`;

export interface Penalty {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  issuedAt?: string;
  matchUpId?: string;
  notes?: string;
  penaltyCode?: string;
  penaltyId: string;
  penaltyType: PenaltyTypeUnion;
  refereeParticipantId?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export enum PenaltyTypeEnum {
  AUDIBLE_OBSCENITY = 'AUDIBLE_OBSCENITY',
  BALL_ABUSE = 'BALL_ABUSE',
  COACHING = 'COACHING',
  DRESS_CODE_VIOLATION = 'DRESS_CODE_VIOLATION',
  EQUIPMENT_VIOLATION = 'EQUIPMENT_VIOLATION',
  FAILURE_TO_SIGN_IN = 'FAILURE_TO_SIGN_IN',
  FAILURE_TO_SIGN_OUT = 'FAILURE_TO_SIGN_OUT',
  FAILURE_TO_COMPLETE = 'FAILURE_TO_COMPLETE',
  INELIGIBILITY = 'INELIGIBILITY',
  LEAVING_THE_COURT = 'LEAVING_THE_COURT',
  NO_SHOW = 'NO_SHOW',
  OTHER = 'OTHER',
  PHYSICAL_ABUSE = 'PHYSICAL_ABUSE',
  PROHIBITED_SUBSTANCE = 'PROHIBITED_SUBSTANCE',
  PUNCTUALITY = 'PUNCTUALITY',
  RACKET_ABUSE = 'RACKET_ABUSE',
  REFUSAL_TO_PLAY = 'REFUSAL_TO_PLAY',
  TIME_VIOLATION = 'TIME_VIOLATION',
  UNSPORTSMANLIKE_CONDUCT = 'UNSPORTSMANLIKE_CONDUCT',
  VERBAL_ABUSE = 'VERBAL_ABUSE',
  VISIBLE_OBSCENITY = 'VISIBLE_OBSCENITY',
}
export type PenaltyTypeUnion = `${PenaltyTypeEnum}`;

export interface Person {
  addresses?: Address[];
  biographicalInformation?: BiographicalInformation;
  birthDate?: string;
  /** Year-precision date of birth (CODES). Use when only the birth year is
   *  known (common in federation junior data). `birthDate` is authoritative when
   *  both are present; age/category eligibility falls back to this via the
   *  calendar-year convention (age-in-year = year − birthYear). */
  birthYear?: number;
  contacts?: Contact[];
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  nationalityCode?: string;
  nativeFamilyName?: string;
  nativeGivenName?: string;
  notes?: string;
  onlineResources?: OnlineResource[];
  otherNames?: string[];
  parentOrganisationId?: string;
  passportFamilyName?: string;
  passportGivenName?: string;
  personId: string;
  personOtherIds?: UnifiedPersonID[];
  previousNames?: string[];
  sectionId?: string;
  sex?: SexUnion;
  standardFamilyName?: string;
  standardGivenName?: string;
  status?: string;
  tennisId?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  wheelchair?: boolean;
}

export interface Address {
  addressLine1?: string;
  addressLine2?: string;
  addressLine3?: string;
  addressName?: string;
  addressType?: AddressTypeUnion;
  city?: string;
  countryCode?: CountryCodeUnion;
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  /**
   * Stored as a number in production records, but written as a string by some
   * producers (e.g. `activateFromSanctioning` stringifies sanctioning coordinates).
   * Both forms are real; consumers must coerce rather than assume.
   */
  latitude?: string | number;
  longitude?: string | number;
  notes?: string;
  postalCode?: string;
  state?: string;
  timeItems?: TimeItem[];
  timeZone?: string;
  updatedAt?: Date | string;
}

export enum AddressTypeEnum {
  HOME = 'HOME',
  MAIL = 'MAIL',
  PRIMARY = 'PRIMARY',
  RESIDENTIAL = 'RESIDENTIAL',
  VENUE = 'VENUE',
  WORK = 'WORK',
}
export type AddressTypeUnion = `${AddressTypeEnum}`;

export interface TeamAttribute {
  teamId?: string;
  teamName?: string;
  jerseyNumber?: string;
  jerseyName?: string;
  position?: string;
  captain?: boolean;
}

export interface BiographicalInformation {
  ageBeganTennis?: number;
  ageTurnedPro?: number;
  birthCountryCode?: CountryCodeUnion;
  coachId?: string;
  createdAt?: Date | string;
  doublePlayingHand?: PlayingDoubleHandCodeUnion;
  extensions?: Extension[];
  height?: number;
  heightUnit?: LengthUnitUnion;
  isMock?: boolean;
  notes?: string;
  organisationIds?: string[];
  placeOfResidence?: string;
  playingHand?: PlayingHandCodeUnion;
  residenceCountryCode?: CountryCodeUnion;
  teamAttributes?: TeamAttribute[];
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  weight?: number;
  weightUnit?: WeightUnitEnum;
}

export enum PlayingDoubleHandCodeEnum {
  BACKHAND = 'BACKHAND',
  BOTH = 'BOTH',
  FOREHAND = 'FOREHAND',
  NONE = 'NONE',
}
export type PlayingDoubleHandCodeUnion = `${PlayingDoubleHandCodeEnum}`;

export enum LengthUnitEnum {
  CENTIMETER = 'CENTIMETER',
  METER = 'METER',
  MILLIMETER = 'MILLIMETER',
}
export type LengthUnitUnion = `${LengthUnitEnum}`;

export enum PlayingHandCodeEnum {
  AMBIDEXTROUS = 'AMBIDEXTROUS',
  LEFT = 'LEFT',
  RIGHT = 'RIGHT',
}
export type PlayingHandCodeUnion = `${PlayingHandCodeEnum}`;

export enum WeightUnitEnum {
  GRAM = 'GRAM',
  KILOGRAM = 'KILOGRAM',
}
export type WeightUnitUnion = `${WeightUnitEnum}`;

export interface UnifiedPersonID {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  organisationId: string;
  personId: string;
  timeItems?: TimeItem[];
  uniqueOrganisationName?: string;
  updatedAt?: Date | string;
}

/**
 * The sex of a PERSON. Distinct from {@link GenderEnum}, which is the gender
 * category of a competition — see the note there for how the two diverge.
 */
export enum SexEnum {
  FEMALE_ABBR = 'F',
  MALE_ABBR = 'M',
  OTHER_ABBR = 'O',

  FEMALE = 'FEMALE',
  MALE = 'MALE',
  OTHER = 'OTHER',
}
export type SexUnion = `${SexEnum}`;

export interface RegistrationProfile {
  // temporal
  createdAt?: Date | string;
  entriesClose?: Date | string;
  entriesOpen?: Date | string;
  updatedAt?: Date | string;
  withdrawalDeadline?: Date | string;

  // entry & eligibility
  eligibilityNotes?: string;
  entryFees?: RegistrationEntryFee[];
  entryMethod?: string;
  entryUrl?: string;

  // logistics (structured + HTML notes)
  accommodation?: LogisticsSection;
  hospitality?: LogisticsSection;
  medicalInfo?: LogisticsSection;
  transportation?: LogisticsSection;

  // simple text
  contingencyPlan?: string;
  dressCode?: string;

  // ceremony & social
  awardsCeremonyDate?: string;
  awardsDescription?: string;
  drawCeremonyDate?: string;
  socialEvents?: SocialEvent[];

  // regulations & compliance
  codeOfConduct?: DocumentLink;
  regulations?: DocumentLink[];

  // branding
  sponsors?: Sponsor[];

  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  timeItems?: TimeItem[];
}

/**
 * Registration facts that genuinely differ between events of the same tournament.
 *
 * Deliberately NOT the full {@link RegistrationProfile}. That type carries `accommodation`,
 * `transportation`, `hospitality`, `sponsors`, `dressCode`, `socialEvents` and `codeOfConduct`,
 * which are tournament-wide by nature — a tournament does not run one hotel block for the over-35s
 * and another for the juniors. Putting the full profile on `Event` would ASSERT that all of them
 * are overridable per event, and would make the field-level cascade unenforceable because most of
 * its fields can never legitimately differ. Six fields, so the wrong data is inexpressible rather
 * than merely discouraged.
 *
 * Resolve with `getEffectiveRegistrationProfile` — never by reading this directly. See that
 * function for why the obvious fallback is wrong.
 */
export interface EventRegistration {
  entriesOpen?: Date | string;
  entriesClose?: Date | string;
  withdrawalDeadline?: Date | string;
  /** fees for THIS event; each entry still states its own `unit` — see {@link RegistrationEntryFee} */
  entryFees?: RegistrationEntryFee[];
  entryUrl?: string;
  eligibilityNotes?: string;
  extensions?: Extension[];
}

/**
 * How an event accepts entries, and how many.
 *
 * Event-grain for a structural reason rather than a presentational one: events within a single
 * `tournamentRecord` can carry DIFFERENT SANCTIONING BODIES (`Event.sanction`, and
 * `eventOtherIds[].isOrigin` at the identity grain), so a limit set by body A must not be expressed
 * at a grain body B shares.
 *
 * There is a second, different question this does NOT answer: what the whole competition can
 * physically schedule and play, given courts, days and daily match limits. The sum of individually
 * valid `entriesLimit` values can exceed that. It is an acceptance rule here; feasibility is the
 * scheduler's to report, and is deliberately not stored — two statements of one fact drift.
 */
export interface EventEntryProfile {
  /** how many entries the event will accept */
  entriesLimit?: number;
  /** intended MAIN draw size before a `drawDefinition` exists to carry one */
  targetDrawSize?: number;
  /**
   * The simple qualifying case: ONE qualifying draw of this size, before a `drawDefinition` exists
   * to carry it. This is the qualifying draw's size, NOT the number of places it fills in MAIN —
   * a 32-draw may send 4 or 8 through. That number is `qualifiersCount`.
   *
   * Not allowed together with `qualifyingProfiles`: one shape or the other states the qualifying.
   */
  qualifyingDrawSize?: number;
  /**
   * How many qualifiers enter the MAIN draw — the MAIN positions held back for them. Direct
   * acceptance places are the MAIN positions less these; see `getEventEntrySpace`.
   *
   * Not allowed together with `qualifyingProfiles`, whose final-stage `qualifyingPositions` state it.
   */
  qualifiersCount?: number;
  /**
   * Qualifying with more than one structure: pre-qualifying feeding qualifying (`stageSequence`
   * 1 then 2), or several qualifying structures, each feeding MAIN at its own `roundTarget`. Mirrors
   * the draw generator's `qualifyingProfiles` input, so a profile can be handed to it unchanged.
   */
  qualifyingProfiles?: EntryQualifyingProfile[];
  selectionProcess?: SelectionProcessUnion;
  /**
   * WHICH scale orders acceptance — 'WTN', 'NTRP', a federation ranking list.
   *
   * `TOP_DOWN_BY_RANKING` alone is under-specified: two events sorting by different scales accept
   * different players. Organisers currently state this in the tournament TITLE, after an asterisk
   * ("*top down by ranking", "*top down by WTN"), which is the evidence that it needs a field.
   */
  selectionScaleName?: string;
  /** how many MAIN places are held for wildcards */
  wildcardCount?: number;
  waitlistEnabled?: boolean;
  extensions?: Extension[];
}

/**
 * One qualifying path into MAIN, as {@link EventEntryProfile.qualifyingProfiles} states it before
 * any structure exists. The structure profile with the highest `stageSequence` is the one that
 * feeds MAIN; its `qualifyingPositions` are the MAIN places this path fills.
 */
export interface EntryQualifyingProfile {
  /** the MAIN round the qualifiers enter; absent means 1. Each profile's resolved roundTarget must be distinct. */
  roundTarget?: number;
  structureProfiles: EntryQualifyingStructureProfile[];
}

export interface EntryQualifyingStructureProfile {
  /** 1 for pre-qualifying when there are two stages; absent means 1 */
  stageSequence?: number;
  drawSize?: number;
  /** how many participants this structure sends on: to the next stage, or to MAIN from the last */
  qualifyingPositions?: number;
}

/**
 * A condition on WHO may enter, beyond the age / gender / rating that {@link Category} already
 * carries.
 *
 * Evidenced by two federations independently. One gates on residency — a level whose name ends
 * "Closed" is open only to competitors of the sanctioning section, which is why its grade and its
 * eligibility rule are currently welded into one facet string. The other gates on membership:
 * "required to compete in all Summer Series tournaments", where the membership is bought from the
 * organisation running the event.
 *
 * **Advisory in v1, and that is deliberate.** CODES does not hold the section rosters or membership
 * registers these resolve against, so most restrictions cannot be evaluated here — see `evaluable`.
 * A restriction that ANNOUNCES itself is strictly more useful than one that stays silent, because
 * silence is indistinguishable from "no restriction". That is the same reasoning `#4711` applied to
 * a validator that cannot evaluate a rule.
 */
export interface EntryRestriction {
  type: EntryRestrictionUnion;
  /**
   * Whose territory, roster or register the restriction resolves against.
   *
   * Required in practice for MEMBERSHIP and RESIDENCY and meaningless without it: "members only" is
   * not a rule until it says whose members. A membership of the organisation running the event and
   * a membership of its national body are different gates.
   */
  organisationId?: string;
  /**
   * WHICH membership, where an organisation sells more than one that confers different rights.
   *
   * One federation's player membership gates entry while its team membership does not, so naming
   * the organisation alone is not enough to decide whether a given competitor satisfies this.
   */
  membershipCategory?: string;
  /** free text for what a consumer should tell a competitor — not parsed */
  description?: string;
  /**
   * Whether this can be decided from the record alone.
   *
   * Defaults to FALSE in effect: a restriction with no explicit `evaluable: true` is treated as
   * undecidable by {@link getParticipantEligibility}, which reports `indeterminate` rather than
   * guessing. Optimism here would be a confident wrong answer about whether someone may play.
   */
  evaluable?: boolean;
  extensions?: Extension[];
}

/**
 * Kinds of entry restriction.
 *
 * Open in spirit — governing bodies invent gates — but enumerated so a consumer can branch on the
 * common ones rather than parse `description`.
 */
export enum EntryRestrictionEnum {
  /** competitor must be of the stated organisation's territory */
  RESIDENCY = 'RESIDENCY',
  /** competitor must hold a membership of the stated organisation */
  MEMBERSHIP = 'MEMBERSHIP',
  /** competitor must hold a ranking or rating at or above a threshold */
  RANKING_FLOOR = 'RANKING_FLOOR',
  /** competitor must hold a current safeguarding / background clearance */
  CLEARANCE = 'CLEARANCE',
  /** entry is by invitation of the organiser */
  INVITATION = 'INVITATION',
  /** stated by the organiser and not one of the above */
  OTHER = 'OTHER',
}
export type EntryRestrictionUnion = `${EntryRestrictionEnum}`;

/** How an event chooses which entries to accept when it is over-subscribed. */
export enum SelectionProcessEnum {
  FIRST_COME_FIRST_SERVED = 'FIRST_COME_FIRST_SERVED',
  TOP_DOWN_BY_RANKING = 'TOP_DOWN_BY_RANKING',
  TOP_DOWN_BY_RATING = 'TOP_DOWN_BY_RATING',
  MANUAL = 'MANUAL',
  LOTTERY = 'LOTTERY',
}
export type SelectionProcessUnion = `${SelectionProcessEnum}`;

export interface LogisticsSection {
  notes?: string;
  options?: LogisticsOption[];
}

export interface LogisticsOption {
  address?: string;
  description?: string;
  email?: string;
  extensions?: Extension[];
  name: string;
  notes?: string;
  phone?: string;
  priceRange?: string;
  url?: string;
}

export interface SocialEvent {
  date?: string;
  description?: string;
  location?: string;
  name: string;
  time?: string;
}

export interface Sponsor {
  logoUrl?: string;
  name: string;
  tier?: string;
  websiteUrl?: string;
}

export interface DocumentLink {
  description?: string;
  name: string;
  url?: string;
}

/**
 * What a competitor pays to enter.
 *
 * Extends {@link MonetaryAmount}, so `unit` is required and the amount cannot be read at the wrong
 * scale. It previously carried a bare `amount` + `currencyCode`, which is the exact ambiguity
 * `MonetaryAmount` was introduced to remove: a federation stating a `6000` entry fee means $60.00,
 * and a reader assuming whole units is out by 100× with nothing in the record to signal it. That
 * was not hypothetical — two captured federation surfaces state this same field at different
 * scales, one in minor units and one in major.
 *
 * NOT a {@link SanctionFee}. A sanction fee is a levy the governing body collects from the
 * organiser; this is the organiser's price to a competitor. Different payer, different setter,
 * different lifecycle. `SanctionFeeKindEnum.ENTRY` exists for an authority-collected per-entry levy
 * and is not a home for this.
 *
 * ## Which events a fee applies to
 *
 * Three selectors, most specific first: `eventId` > `category` > `eventType`. All are optional, and
 * a fee with none applies to the whole tournament. `eventType` alone cannot distinguish a $75
 * over-35 doubles from a $95 open doubles when both are on the same tournament, which is why
 * `eventId` exists; `eventType` and `category` are kept because organisers genuinely do price "all
 * doubles" once without enumerating events.
 */
export interface RegistrationEntryFee extends MonetaryAmount {
  /** the specific event this fee buys entry to — the most specific selector */
  eventId?: string;
  category?: string;
  eventType?: EventTypeUnion;
  /**
   * Window in which this price is the one charged, for early-bird and late-entry pricing.
   *
   * Without it, an early rate and a late rate are two records with no stated relationship, and a
   * consumer computing "what does this cost" has no way to exclude the one that has expired. Both
   * ends optional: an early-bird rate with no `appliesFrom` has simply always been available.
   */
  appliesFrom?: string;
  appliesTo?: string;
  extensions?: Extension[];
}

/**
 * An award of prize money — a {@link MonetaryAmount} with provenance.
 *
 * Extends `MonetaryAmount` rather than redeclaring `amount`/`currencyCode` so there is exactly ONE
 * money shape in CODES. That also means prize money now states its `unit`, which it previously did
 * not: `{ amount: 4000, currencyCode: 'USD' }` was readable as either $40.00 or $4,000 with nothing
 * to choose between them.
 *
 * A `PrizeMoney[]` may legitimately mix currencies (an event offering awards in two markets), so
 * consumers MUST NOT sum `amount` across the array without first grouping by `currencyCode` and
 * `unit` — the sum is otherwise meaningless.
 */
export interface PrizeMoney extends MonetaryAmount {
  /**
   * Never set. Declared as `never` so a {@link PrizeMoneyAward}`[]` — a ladder, where every entry
   * carries a `finishingPosition` — cannot be passed where a list of TOTALS is expected. Without
   * it TypeScript's structural typing accepts the substitution silently, and `sumAgainstBound`
   * returns a confident, correctly-denominated, wrong number. See `PrizeMoneyAward`.
   */
  finishingPosition?: never;
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/**
 * What ONE finishing position was worth.
 *
 * `PrizeMoney` states a total; a `PrizeMoneyAward[]` states the ladder that produced it.
 * Competitions commonly award money the way they award ranking points — by how far you got — and
 * CODES could previously record only the sum, or drop the ladder entirely. A single tournament
 * routinely carries several ladders that are not derivable from one another: a main draw, its
 * qualifying, and smaller-draw events each publish their own.
 *
 * `finishingPosition` carries the SAME semantics as `finishingPositionRanges` in the
 * ranking-points policies (`AwardProfile`, `types/rankingTypes.ts`): the MAXIMUM finishing position
 * of the range the award covers. In a 128 draw the first-round losers finish 65th-128th, so their
 * rung is `128`; semi-finalists finish 3rd-4th, so theirs is `4`. A Grand Slam singles ladder
 * therefore lands on 1, 2, 4, 8, 16, 32, 64, 128 — the exact keys `grandSlamSingles` already uses
 * in `TEMPLATE_RANKING_POINTS_ATP`, because they describe the same eight outcomes. That is the point
 * of reusing the key: "R16 was worth 200 points and 480,000" becomes one join rather than two
 * vocabularies.
 *
 * Position rather than round, for the reason the points policies chose it: round-robins,
 * consolations and playoffs have no clean "round you lost in", so a round-keyed model cannot
 * express them at all.
 *
 * ## `roundCode` is NOT `finishingPosition`, and they run in opposite directions
 *
 * A "Round 1" rung is what a first-round LOSER received — the LAST finishing position, not the
 * first. Code that maps round one to position one inverts the whole ladder and pays the champion
 * the qualifier's cheque, with nothing in the data to signal it. Nor is the mapping fixed: the same
 * round code is position 128 in a 128 draw and position 16 in a 16 draw, so a round number means
 * nothing without the draw size. That is precisely why the position is what gets stored — and why
 * `roundName` / `roundCode` are kept beside it, so the conversion stays auditable instead of lost.
 *
 * The top rung is not always position 1, either. A qualifying ladder's last rung is what the losers
 * of the final qualifying round received; the players who came through are paid from the MAIN
 * draw's ladder, so a qualifying ladder may carry no rung at position 1 at all.
 *
 * ## A ladder is not a list of totals — never sum one
 *
 * Each rung is what ONE competitor at that position received. A tournament's outlay is the sum of
 * `amount x (competitors finishing in that range)`. For a 128 draw whose eight rungs run 140,000 /
 * 190,000 / 290,000 / 480,000 / 780,000 / 1,450,000 / 2,800,000 / 5,500,000, adding the rungs gives
 * 11,630,000 while the actual outlay is 37,840,000 — the naive figure is not the purse, nor
 * anything else. This is why awards get their own field instead of being folded into `prizeMoney`.
 *
 * That is enforced rather than merely documented. `PrizeMoney` declares `finishingPosition?: never`
 * for this single purpose, so passing a ladder where a list of totals is expected is a compile
 * error — structural typing would otherwise accept the substitution in silence, and
 * `sumAgainstBound` would return a confident, wrong, correctly-denominated number.
 *
 * As with `PrizeMoney`, `unit` is required and load-bearing. Publishers disagree on scale and on
 * formatting: whole units as a comma-formatted STRING (which `Number()`s to `NaN`), whole units as
 * an integer, and minor units as an integer all occur. Parsing is the producer's job; declaring the
 * scale is this type's.
 */
export interface PrizeMoneyAward extends MonetaryAmount {
  /**
   * Maximum finishing position of the range this award covers — `1` winner, `2` finalist,
   * `4` semi-finalist, `128` first-round loser in a 128 draw. A position, never a round number.
   */
  finishingPosition: number;
  /** the authority's own label for the rung, where it publishes one (`'Quarter-Finals'`) */
  roundName?: string;
  /** the authority's own code for the rung, where it publishes one (`'Q'`, `'W'`, `'1'`) */
  roundCode?: string;
  extensions?: Extension[];
  notes?: string;
}

export interface UnifiedTournamentID {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  /** marks this entry as the source the RECORD originated from — the ingest or
   *  sanctioning system the whole tournament was acquired from. At most one entry per
   *  tournament should carry it; every other entry is a system the tournament is merely
   *  also known to (typically acquired by copy-back).
   *
   *  Mirrors {@link UnifiedEventID.isOrigin} one grain up. The two are independent: a
   *  record acquired wholesale from one organisation can still carry events sanctioned
   *  by others, so neither flag can be inferred from the other.
   *
   *  Unlike `UnifiedEventID`, `tournamentId` here stays REQUIRED. `eventId` is optional
   *  at event grain because the origin may not hold the event yet; at tournament grain
   *  the id is the entire payload, and an entry without one carries no identity at all. */
  isOrigin?: boolean;
  notes?: string;
  organisationId: string;
  timeItems?: TimeItem[];
  tournamentId: string;
  uniqueOrganisationName?: string;
  updatedAt?: Date | string;
}

/**
 * CODES first-class: a DRAW's identity in another organisation's system — the
 * draw-grain member of the `Unified*ID` family ({@link UnifiedTournamentID},
 * {@link UnifiedEventID}, {@link UnifiedParticipantID}, {@link UnifiedPersonID},
 * {@link UnifiedVenueID}).
 *
 * Carried on `DrawDefinition.drawOtherIds[]`. It exists because an outside organisation's
 * draw-grain object is frequently the ONLY grain that carries the identity and the
 * metadata worth addressing. UTR is the motivating case: a UTR "flight" is a real remote
 * object with its own GUID, its own `drawSize`, and its own UTR-band bounds, and it maps
 * 1:1 to a CODES `drawDefinition` — while UTR has no event-grain object at all, so the
 * CODES event above it is a synthetic gender × matchUpType grouping with no counterpart
 * to record.
 *
 * Every id attribute is OPTIONAL and belongs to `organisationId`, never to the carrying
 * record. Populate only the ones the origin system actually has: UTR supplies
 * `tournamentId` (its event id) + `drawId` (the flight GUID) and no `eventId`, and an
 * origin that models events supplies `eventId` too. `drawId` is absent until the draw
 * exists there, which is the copy-back case — see {@link UnifiedEventID}.
 */
export interface UnifiedDrawID {
  createdAt?: Date | string;
  /** that organisation's id for this draw */
  drawId?: string;
  /** that organisation's id for the event carrying this draw, when it models events */
  eventId?: string;
  extensions?: Extension[];
  isMock?: boolean;
  /** marks this entry as the source the draw originated from. At most one entry per draw
   *  should carry it. */
  isOrigin?: boolean;
  notes?: string;
  organisationId: string;
  timeItems?: TimeItem[];
  /** **that organisation's** tournamentId — never the carrying record's */
  tournamentId?: string;
  uniqueOrganisationName?: string;
  updatedAt?: Date | string;
}

/**
 * CODES first-class: an EVENT's identity in another organisation's system —
 * the event-grain member of the `Unified*ID` family
 * ({@link UnifiedTournamentID}, {@link UnifiedPersonID}, {@link UnifiedVenueID}).
 *
 * Carried on `Event.eventOtherIds[]`. It exists because a single tournamentRecord
 * can hold events sanctioned by SEVERAL organisations, each of which has its own
 * internal `tournamentId`. The record has exactly one `tournamentId`; an event's
 * sanctioning tournament is independent of it, and the sanctioning body may hold no
 * record that carries the event at all.
 *
 * `tournamentId` is therefore OPTIONAL and deliberately *not* the carrying record's:
 * it is the id of the tournament in `organisationId`'s system. `eventId` is likewise
 * that system's id for this event, which is absent until the event exists there —
 * an event may be copied back to its origin after the fact, or through an external
 * API integration, at which point the returned id is written here.
 */
/**
 * CODES first-class: a PARTICIPANT's identity in another organisation's system — the
 * participant-grain member of the `Unified*ID` family ({@link UnifiedTournamentID},
 * {@link UnifiedEventID}, {@link UnifiedPersonID}, {@link UnifiedVenueID}).
 *
 * Carried on `Participant.participantOtherIds[]`. It exists because
 * {@link UnifiedPersonID} cannot cover every competitor: `personOtherIds` hangs off
 * `participant.person`, and a **PAIR or TEAM participant has no `person`** — only
 * `individualParticipantIds`. So a pair or team registered with an outside body had
 * nowhere to record that body's id for it.
 *
 * Sitting on the participant rather than the person makes it uniform across INDIVIDUAL,
 * PAIR and TEAM, and it is what lets an integration layer address results back to the
 * sanctioning system that registered them.
 */
export interface UnifiedParticipantID {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  organisationId: string;
  /** that organisation's id for this participant — its registration/entry identity, which
   *  need not resemble any id of ours */
  participantId: string;
  timeItems?: TimeItem[];
  uniqueOrganisationName?: string;
  updatedAt?: Date | string;
}

export interface UnifiedEventID {
  createdAt?: Date | string;
  eventId?: string;
  extensions?: Extension[];
  /** marks this entry as the SANCTIONING SOURCE the event originated from. At most one
   *  entry per event should carry it; every other entry is a system the event is merely
   *  also known to (typically acquired by copy-back). */
  isOrigin?: boolean;
  isMock?: boolean;
  notes?: string;
  organisationId: string;
  timeItems?: TimeItem[];
  tournamentId?: string;
  uniqueOrganisationName?: string;
  updatedAt?: Date | string;
}

export interface Venue {
  addresses?: Address[];
  contacts?: Contact[];
  courts?: Court[];
  createdAt?: Date | string;
  dateAvailability?: Availability[];
  defaultEndTime?: string;
  defaultStartTime?: string;
  // CODES first-class: previously stored as `disabled` extension
  disabled?: boolean | { dates?: string[] };
  extensions?: Extension[];
  // Canonical cross-tournament facility identity (courthive-facilities). Defaults
  // to venueId — a venue is its own facility unless several venues dedupe to one
  // physical facility. Read into the read-model `facility_id` by cast().
  facilityId?: string;
  isMock?: boolean;
  isPrimary?: boolean;
  notes?: string;
  onlineResources?: OnlineResource[];
  parentOrganisationId?: string;
  roles?: string[];
  subVenues?: Venue[];
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  venueAbbreviation?: string;
  venueId: string;
  venueName?: string;
  venueOtherIds?: UnifiedVenueID[];
  venueType?: string;
}

export interface Court {
  altitude?: number;
  courtDimensions?: string;
  courtId: string;
  courtName?: string;
  createdAt?: Date | string;
  dateAvailability?: Availability[];
  // CODES first-class: previously stored as `disabled` extension
  disabled?: boolean | { dates?: string[] };
  /**
   * The sport this court is for. Absent means unspecified, NOT tennis — a court nobody has
   * declared a discipline for is not evidence that it is a tennis court, and defaulting it
   * would invent data.
   *
   * A physical surface can serve more than one sport (a tennis court with pickleball lines, or a
   * portable net dropped on it). That is a court CAPABILITY and is deliberately NOT modelled
   * here: this field says what the court IS, so a dedicated pickleball court is distinguishable
   * from a tennis court. Do not repurpose it to mean "can also host" — that turns one physical
   * slab into two schedulable courts.
   *
   * Open vocabulary, like `Event.discipline`: normalize with `normalizeDiscipline` and constrain
   * with the `allowedDisciplines` policy where a fixed list is required.
   */
  discipline?: DisciplineUnion;
  extensions?: Extension[];
  floodlit?: boolean;
  indoorOutdoor?: IndoorOutdoorUnion;
  isMock?: boolean;
  latitude?: string;
  longitude?: string;
  notes?: string;
  onlineResources?: OnlineResource[];
  pace?: string;
  surfaceCategory?: SurfaceCategoryUnion;
  surfacedDate?: Date | string;
  surfaceType?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
  // Written by addCourt on every court (the parent venue's id). Declared so the type and
  // tournament.schema.json agree with the records the engine actually writes.
  venueId?: string;
}

export interface Availability {
  bookings?: Booking[];
  createdAt?: Date | string;
  date?: string;
  endTime?: string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  startTime?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/**
 * What a court booking represents. Persisted on `Booking.bookingType`.
 *
 * DRYING is deliberately distinct from MAINTENANCE: maintenance is planned and
 * can usually be deferred, drying is reactive and cannot — they need separate
 * scheduling precedence, and collapsing them makes "how much court time did we
 * lose to weather?" unanswerable after the fact.
 *
 * SCHEDULED is an umbrella for court time allocated to tournament play — it
 * means the time is spoken for, whether or not a specific matchUp ends up on
 * the court. It is NOT how scheduled matchUps reach the availability engine:
 * those arrive through `AvailabilityEngine.importScheduledMatchUps()`, which
 * builds SCHEDULED blocks straight from matchUps and never touches
 * `bookingType`.
 *
 * The engine-side vocabulary these map onto is `BLOCK_TYPES` (a superset — it
 * also carries derived and legacy states that are never persisted here).
 */
export enum BookingTypeEnum {
  BLOCKED = 'BLOCKED',
  CLOSED = 'CLOSED',
  DRYING = 'DRYING',
  MAINTENANCE = 'MAINTENANCE',
  PRACTICE = 'PRACTICE',
  RESERVED = 'RESERVED',
  SCHEDULED = 'SCHEDULED',
}
export type BookingTypeUnion = `${BookingTypeEnum}`;

export interface Booking {
  bookingId?: string;
  // Widened with `(string & {})` so unrecognised values from external sources
  // still type-check while known members keep autocompleting. The engine maps
  // anything unrecognised to BLOCK_TYPES.BLOCKED — see BOOKING_TYPE_MAP.
  bookingType?: BookingTypeUnion | (string & {});
  capacity?: number | null;
  /** a grid booking: the first court-grid row it blocks (1-based); a time booking has none */
  courtOrder?: number;
  createdAt?: Date | string;
  endTime?: string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  registrations?: PracticeRegistration[];
  /** a grid booking: how many consecutive rows from `courtOrder` it blocks */
  rowCount?: number;
  startTime?: string;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

/**
 * Lifecycle of one participant's registration against a PRACTICE booking.
 *
 * Enum-only by design — there is deliberately no const-module twin. Both values
 * are strings that already carry unrelated meanings elsewhere in the domain:
 * `CONFIRMED` is an entry status (`entryStatusValues`) and `CANCELLED` is both a
 * matchUp status (`matchUpStatusValues`) and a tournament status
 * (`tournamentConstants`). Pinning this vocabulary to any of those buckets would
 * assert a relationship that does not exist, and minting a third `CANCELLED`
 * const would make an import ambiguous at a glance. Same call, same reasoning as
 * `DrawStatusEnum`. The enum is value-exported (see `types/enumExports.ts`), so
 * consumers reach `PracticeRegistrationStatusEnum.CONFIRMED` at runtime.
 */
export enum PracticeRegistrationStatusEnum {
  CONFIRMED = 'CONFIRMED',
  CANCELLED = 'CANCELLED',
}
export type PracticeRegistrationStatusUnion = `${PracticeRegistrationStatusEnum}`;

export interface PracticeRegistration {
  cancelledAt?: Date | string;
  createdAt?: Date | string;
  endTime: string;
  extensions?: Extension[];
  notes?: string;
  participantId: string;
  registeredAt?: Date | string;
  registrationId: string;
  startTime: string;
  status?: PracticeRegistrationStatusUnion;
  timeItems?: TimeItem[];
  updatedAt?: Date | string;
}

export interface UnifiedVenueID {
  createdAt?: Date | string;
  extensions?: Extension[];
  isMock?: boolean;
  notes?: string;
  organisationId: string;
  timeItems?: TimeItem[];
  uniqueOrganisationName?: string;
  updatedAt?: Date | string;
  venueId: string;
}

export enum WeekdayEnum {
  MON = 'MON',
  TUE = 'TUE',
  WED = 'WED',
  THU = 'THU',
  FRI = 'FRI',
  SAT = 'SAT',
  SUN = 'SUN',
}
export type WeekdayUnion = `${WeekdayEnum}`;

// ---------------------------------------------------------------------------
// Sanction INSTANCE model — "being sanctioned"
// ---------------------------------------------------------------------------
//
// Everything above models BECOMING sanctioned: `SanctioningRecord` is the application, held by
// AMS, that a governing body decides on. What follows models BEING sanctioned — the decision as an
// attribute of the competition itself, which travels with the tournamentRecord.
//
// That attribute used to be `processCodes: ['SANCTIONED']`, a bare string in an array. Real
// federation data does not fit a boolean. Three axes are involved, and every system observed
// conflates at least two of them:
//
//   decision       did the application succeed?              USTA: `sanctionStatus: APPROVED`
//   recognition    what does the body ASSERT about the event? USA Swimming: SANCTIONED|APPROVED|OBSERVED
//   classification what competitive grade is conferred?       USTA: `level`, with `isRanking`
//
// Keeping them apart is what makes USTA's real data expressible: its tournaments are
// simultaneously `sanctionStatus: "APPROVED"` and `level: "Unsanctioned"` — approved to run by the
// district, conferring no ranking status. Under one axis that reads as a contradiction; under
// three it is decision=APPROVED, recognition=UNSANCTIONED, classification=absent.

/**
 * Outcome of the sanctioning decision — the workflow axis.
 *
 * Distinct from {@link SanctioningStatusEnum}, which tracks an application through review. This is
 * what the competition ended up with, including outcomes an application-side state machine has no
 * reason to model: authority-initiated `REVOKED`/`SUSPENDED`/`DOWNGRADED` are routine annual
 * outcomes at several federations, and are NOT `WITHDRAWN` — withdrawal is applicant-initiated.
 */
export enum SanctionDecisionEnum {
  /** applied for, not yet decided */
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  /** approved subject to conditions not yet met */
  CONDITIONAL = 'CONDITIONAL',
  DENIED = 'DENIED',
  /** applicant-initiated */
  WITHDRAWN = 'WITHDRAWN',
  /** authority-initiated, after approval */
  REVOKED = 'REVOKED',
  /** authority-initiated, temporary */
  SUSPENDED = 'SUSPENDED',
  /** lapsed rather than decided against */
  EXPIRED = 'EXPIRED',
  /** approved, but at a lower classification than applied for */
  DOWNGRADED = 'DOWNGRADED',
}
export type SanctionDecisionUnion = `${SanctionDecisionEnum}`;

/**
 * What the governing body asserts about the competition — the recognition axis.
 *
 * Modelled on USA Swimming Article 202, which is the most explicit published vocabulary found:
 * each value implies a different enforced rule subset, a different participant-eligibility rule, a
 * different issuing authority and a different downstream consequence. A boolean collapses all four.
 */
export enum RecognitionEnum {
  /** the body's own competition, under the whole of its rulebook */
  SANCTIONED = 'SANCTIONED',
  /** run by someone else, under an enumerated SUBSET of the body's rules; mixed eligibility */
  APPROVED = 'APPROVED',
  /** run under another body's rules; spot-verified so results may still count */
  OBSERVED = 'OBSERVED',
  /** another body's competition accepted wholesale by reference (e.g. USA Swimming ← NCAA) */
  RECOGNISED = 'RECOGNISED',
  /** permitted to use the body's marks/programme without competitive standing */
  LICENSED = 'LICENSED',
  /** known to the body and explicitly outside its competitive structure */
  UNSANCTIONED = 'UNSANCTIONED',
}
export type RecognitionUnion = `${RecognitionEnum}`;

/**
 * Where a body sits in a governance hierarchy.
 *
 * Deliberately broader than {@link TournamentLevelEnum} (which is the ORGANISATIONAL SCOPE of a
 * competition) because the chain that approves an event is not the same thing as the reach of the
 * event. Observed chains vary in depth from 1 to 5 and do not always cascade: some federations
 * approve only at the regional tier, and at least one requires JOINT approval by two co-equal
 * bodies, so `approvalChain` must not be assumed to be a strict containment ladder.
 */
export enum AuthorityRoleEnum {
  INTERNATIONAL = 'INTERNATIONAL',
  NATIONAL = 'NATIONAL',
  ZONE = 'ZONE',
  SECTION = 'SECTION',
  REGION = 'REGION',
  PROVINCE = 'PROVINCE',
  STATE = 'STATE',
  COUNTY = 'COUNTY',
  DISTRICT = 'DISTRICT',
  LEAGUE = 'LEAGUE',
  CONFERENCE = 'CONFERENCE',
  CLUB = 'CLUB',
  /** the organisation running the competition, when it is itself part of the chain */
  PROVIDER = 'PROVIDER',
}
/** An authority's role: one the enum names, or the role a provider's own hierarchy uses. */
export type AuthorityRoleUnion = `${AuthorityRoleEnum}` | (string & {});

/** How hard a ruleset bites. Three independent policy systems converged on these three values. */
export enum SanctionEnforcementEnum {
  /** non-compliance blocks */
  ENFORCE = 'ENFORCE',
  /** non-compliance is recorded, the competition still counts */
  AUDIT = 'AUDIT',
  /** non-compliance is surfaced to the organiser only */
  WARN = 'WARN',
}
export type SanctionEnforcementUnion = `${SanctionEnforcementEnum}`;

/**
 * Whether a monetary `amount` is expressed in the currency's smallest unit or in whole units.
 *
 * Stated explicitly rather than assumed, because the assumption is silently wrong half the time and
 * the error is invisible: a federation reporting a 4000 sanction fee means 40.00 USD, and a reader
 * assuming whole units is off by 100× with nothing to signal it. The minor-unit exponent is
 * currency-specific (USD 2, JPY 0, KWD 3), so `currencyCode` is what makes `MINOR` resolvable.
 */
export enum CurrencyUnitEnum {
  /** the currency's smallest unit — `{ amount: 4000, currencyCode: 'USD', unit: 'MINOR' }` is $40.00 */
  MINOR = 'MINOR',
  /** whole currency units — `{ amount: 40, currencyCode: 'USD', unit: 'MAJOR' }` is $40.00 */
  MAJOR = 'MAJOR',
}
export type CurrencyUnitUnion = `${CurrencyUnitEnum}`;

/**
 * An amount of money that cannot be stated ambiguously.
 *
 * All three fields are required together by construction. That is the point: an optional `unit`
 * would reintroduce exactly the ambiguity this type exists to remove, since the omitted case is
 * indistinguishable from the unconsidered one.
 *
 * `PrizeMoney` extends this, so prize money states its unit too. Every monetary field in CODES
 * should be built on this type rather than redeclaring an amount and a currency.
 */
export interface MonetaryAmount {
  amount: number;
  currencyCode: string;
  unit: CurrencyUnitUnion;
}

/** Shape of a levy. Federations charge flat, per-entry, percentage, and capped-per-entry fees. */
export enum SanctionFeeKindEnum {
  /** paid by the organiser to the authority for the sanction itself */
  SANCTION = 'SANCTION',
  /** per-player levy passed to the authority (USTA "head tax") */
  HEAD_TAX = 'HEAD_TAX',
  /** surcharge for applying after a deadline */
  LATE = 'LATE',
  /** what a competitor pays to enter */
  ENTRY = 'ENTRY',
}
export type SanctionFeeKindUnion = `${SanctionFeeKindEnum}`;

/** A body in the approval chain. Only `organisationId` OR `organisationName` need be known. */
export interface SanctioningAuthority {
  organisationAbbreviation?: string;
  organisationName?: string;
  organisationId?: string;
  role?: AuthorityRoleUnion;
  /** the authority's own code for its territory, where it publishes one (USTA section '070') */
  regionCode?: string;
  extensions?: Extension[];
}

/**
 * A levy attached to the sanction.
 *
 * `amount` and `percentage` are not exclusive: a head tax is commonly `{fixedFee, percentageFee}`,
 * and at least one federation charges per-entry with an absolute cap, which needs all three of
 * `amount`, `perParticipant` and `maximumAmount`.
 */
export interface SanctionFee {
  feeKind?: SanctionFeeKindUnion;
  /** the levy itself — currency and unit travel with the amount, so it cannot be misread */
  fee?: MonetaryAmount;
  /** proportional levy, where a body charges a percentage instead of or alongside a fixed amount */
  percentage?: number;
  /** `fee` is charged per competitor rather than per competition */
  perParticipant?: boolean;
  /** cap on the total when `perParticipant` is set */
  maximum?: MonetaryAmount;
  /** draw stage or event the fee applies to, where a federation prices them separately */
  appliesTo?: string;
  note?: string;
}

/** What the sanction actually buys. None of these is derivable from the classification. */
export interface SanctionConferral {
  /** results count toward the authority's ranking lists (USTA `isRanking`, ITA `isConferenceMatch`) */
  rankingEligible?: boolean;
  /** which points profile applies, when the authority runs more than one */
  rankingPointsProfile?: string;
  /** results may set records */
  recordEligible?: boolean;
  /** times/results are "official" for qualification purposes even if not ranked */
  officialResults?: boolean;
  /** the sanction carries the authority's liability cover — the reason many organisers apply */
  insured?: boolean;
  extensions?: Extension[];
}

/**
 * The rulebook in force, pinned to an edition.
 *
 * Pinning is not optional. Governing-body rulebooks are annual, and a sanction granted under one
 * edition must not silently re-validate against the next. `appliedRules` exists because a body may
 * enforce only an enumerated SUBSET of its rules at lower recognition levels.
 */
export interface SanctionRuleset {
  rulesetId?: string;
  /** e.g. '2026' — the edition in force when the decision was made */
  edition?: string;
  enforcement?: SanctionEnforcementUnion;
  /** identifiers of the specific rules enforced, when only a subset applies */
  appliedRules?: string[];
  extensions?: Extension[];
}

/** Provenance of the decision — who decided, when, and whether it can be appealed. */
export interface SanctionDecisionRecord {
  decidedAt?: string;
  decidedByPersonId?: string;
  decidedByName?: string;
  /** false where the denial rested on a rule the appeal body cannot overturn */
  appealable?: boolean;
  reason?: string;
  note?: string;
}

/** An identifier the authority issues for the competition (USTA `identificationCode`, '26-80173'). */
export interface SanctionIdentifier {
  organisationId?: string;
  identifier: string;
  /** what kind of identifier this is, where an authority issues more than one */
  identifierType?: string;
}

/**
 * A governing body's decision about a competition, as an attribute of that competition.
 *
 * Attach to `Tournament.sanction` for the common case. `Event.sanction` exists because grade is
 * genuinely event-grain in several federations — one tournament routinely carries different
 * categories for different age groups — mirroring the existing `tournamentTier`/`eventTier` pair.
 * Where an event carries no sanction of its own, the tournament's applies.
 *
 * Multiple sanctions are expressed as multiple entries in `Tournament.sanctions`; `sanction` is the
 * primary. Dual sanctioning is real (an international-grade event usually also carries national
 * approval, and one federation requires two co-equal approvals), so consumers must not assume a
 * single authority.
 */
export interface TournamentSanction {
  /** the workflow outcome */
  decision?: SanctionDecisionUnion;
  /** what the authority asserts about the competition */
  recognition?: RecognitionUnion;
  /** the grade conferred — reuses the CODES tier shape, so 'Unsanctioned' is expressible */
  classification?: TierClassification;
  /** the body whose decision this is — the terminal approver */
  authority?: SanctioningAuthority;
  /** the resolved chain, ordered broadest → narrowest. Not necessarily a containment ladder. */
  approvalChain?: SanctioningAuthority[];
  decisionRecord?: SanctionDecisionRecord;
  confers?: SanctionConferral;
  ruleset?: SanctionRuleset;
  /** link back to the application this decision came from, where one is held */
  sanctioningId?: string;
  identifiers?: SanctionIdentifier[];
  fees?: SanctionFee[];
  /** the window in which the application was accepted, where the authority publishes one */
  submissionWindow?: { from?: string; to?: string; timeZone?: string };
  /** the limits the sanctioning provider's rules set for this tournament: provider-defined, enforced by the factory */
  constraints?: SanctionConstraints;
  extensions?: Extension[];
  timeItems?: TimeItem[];
}

/**
 * Limits a sanctioning provider's rules set for one tournament. The provider defines its rules where sanctioning
 * applications are reviewed, and they are resolved into these limits there; the factory enforces them and never
 * derives them. A tournament with none is unconstrained.
 */
export interface SanctionConstraints {
  /** the provider whose rules define these limits: required, a limit with no author is not a sanction constraint */
  definedBy: { providerId: string; organisationName?: string };
  /** which of that provider's rule sets produced them */
  source?: { policyName?: string; policyVersion?: string };
  events: SanctionEventConstraints[];
  extensions?: Extension[];
}

/** The limits for the events an entry matches: eventType always; eventName and categoryName when stated. */
export interface SanctionEventConstraints {
  /** Explicit per-limit override ceilings authorized by the sanctioning record; absent fields grant no permission. */
  overrideLimits?: {
    drawSize?: number;
    maxWildcards?: number;
    maxAlternates?: number;
    maxQualifiers?: number;
  };
  match: { eventType: EventTypeUnion; eventName?: string; categoryName?: string };
  drawSize?: number;
  maxWildcards?: number;
  maxAlternates?: number;
  maxQualifiers?: number;
}

/**
 * Minutes to get between two venues (scheduling-pipeline.md § 3.4). Symmetric unless `oneWay`, when it runs from
 * `venueIds[0]` to `venueIds[1]` only. `sanctioned` records a sanctioning body's value, a floor `minutes` never goes below.
 */
export interface VenueTransitEntry {
  venueIds: [string, string];
  minutes: number;
  oneWay?: boolean;
  sanctioned?: { minutes: number; sanctioningId?: string };
}
