import type {
  VoluntaryConsolationPolicy,
  CompetitiveBandsPolicy,
  PositionActionsPolicy,
  MatchUpActionsPolicy,
  ParticipantPolicy,
  ProgressionPolicy,
  AvoidancePolicy,
  ScoringPolicy,
  FeedInPolicy,
  AuditPolicy,
  DrawsPolicy,
  PrintPolicy,
} from './policyShapes';
import type { ConflictOfInterestPolicy } from './officiatingTypes';
import type { CompetitionPolicy } from './competitionPolicyTypes';
import type { SanctioningPolicy } from './sanctioningTypes';
import type { RankingPolicy } from './rankingTypes';
import { DOUBLES_EVENT, SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import type { RotatingPartnerTallyPolicy } from './rotatingPartnerTally';
import { SignedInStatusUnion } from '@Constants/participantConstants';
import type { RoundRobinTallyPolicy } from './roundRobinTallyPolicy';
import type { HydrationCache } from './hydrationCacheTypes';
import { GroupedMatchUp, HydratedMatchUp, HydratedParticipant } from './hydrated';
import { ErrorType } from '@Constants/errorConditionConstants';
import type { RatingsPolicy } from './ratingsPolicyTypes';
import type { Attribution } from './presenceTypes';
import type { LadderPolicy } from './ladderTypes';
import {
  Category,
  DrawDefinition,
  Entry,
  Event,
  Extension,
  MatchUpFinishingPositionRange,
  StageTypeUnion,
  TeamCompetitor,
  TimeItem,
  Tournament,
  EventTypeUnion,
  ParticipantTypeUnion,
  GenderUnion,
  SexUnion,
  ParticipantRoleUnion,
  MatchUpStatusUnion,
  DrawTypeUnion,
  SeedingProfileUnion,
  SeedingBasisUnion,
  MatchUpSchedule,
  MatchUpScheduleItems,
  TieFormat,
  Structure,
  MatchUp,
  Participant,
  Score,
} from './tournamentTypes';
import {
  POLICY_TYPE_SEEDING,
  POLICY_TYPE_SCORING,
  POLICY_TYPE_ROTATING_PARTNER_TALLY,
  POLICY_TYPE_VOLUNTARY_CONSOLATION,
  POLICY_TYPE_OFFICIATING_CONFLICT,
  POLICY_TYPE_COMPETITIVE_BANDS,
  POLICY_TYPE_ROUND_ROBIN_TALLY,
  POLICY_TYPE_POSITION_ACTIONS,
  POLICY_TYPE_RANKING_POINTS,
  POLICY_TYPE_SCHEDULING,
  POLICY_TYPE_ROUND_NAMING,
  POLICY_TYPE_MATCHUP_ACTIONS,
  POLICY_TYPE_PARTICIPANT,
  POLICY_TYPE_PROGRESSION,
  POLICY_TYPE_COMPETITION,
  POLICY_TYPE_SANCTIONING,
  POLICY_TYPE_AVOIDANCE,
  POLICY_TYPE_FEED_IN,
  POLICY_TYPE_LADDER,
  POLICY_TYPE_RATINGS,
  POLICY_TYPE_AUDIT,
  POLICY_TYPE_DRAWS,
  POLICY_TYPE_PRINT,
} from '@Constants/policyConstants';
import type { DrawPublishingDetails } from './publishingTypes';
import type { MockQualifyingProfile } from './mocksTypes';

export type FactoryEngine = {
  [key: string]: any;
};

export type { FactoryEngineMethod } from './factoryEngineMethods';

export type TournamentRecords = {
  [key: string]: Tournament;
};

/** A value no part of which may be written: what a `readOnly` engine read returns. */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

/** A tournament record read with `getTournament({ readOnly: true })`: the engine's own, not a copy. */
export type ReadonlyTournament = DeepReadonly<Tournament>;

export type CheckInOutParticipantArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  matchUp?: MatchUp | HydratedMatchUp;
  /** the SUBJECT — an INDIVIDUAL participant. A PAIR or TEAM is refused (CODES 7.0.0) */
  participantId: string;
  matchUpId: string;
  event?: Event;
  /** who ATTESTED the presence — never who is present. May name somebody not in the record */
  attributedTo?: Attribution;
  /** ISO — when the presence HAPPENED, as opposed to when this instance wrote it. Defaults to now */
  occurredAt?: string;
  /** supply to make a replayed mutation idempotent across a disconnected sync */
  attestationId?: string;
  notes?: string;
};

export type ScheduleTimesResult = { scheduleTime: string };

export type SeedBlock = {
  drawPositions: number[];
  seedNumbers: number[];
};

export type SeedingProfile = {
  groupSeedingThreshold?: number;
  /**
   * Seeding pattern for a seed block. `ADJACENT` is a synonym for `CLUSTER`.
   * Unrelated to `PositioningProfileEnum`, which governs a different concern.
   */
  positioning?: SeedingProfileUnion;
  nonRandom?: boolean;
};

/**
 * One row of a seeding policy's `seedsCountThresholds`.
 *
 * With `drawSizeProgression` the largest threshold at or below the draw size applies;
 * without it, only an exact `drawSize` match does.
 */
export type SeedsCountThreshold = {
  minimumParticipantCount: number;
  seedsCount: number;
  drawSize: number;
};

/**
 * The `seedingProfile` as it appears in a SEEDING **policy** — a superset of
 * {@link SeedingProfile}, which is the profile as it applies to a single draw.
 *
 * A policy may express the profile three ways, and `validateAndDeriveDrawValues`
 * resolves them in this order:
 *
 * 1. an explicit `seedingProfile` param on the draw-generation call;
 * 2. `drawTypes[drawType]` — a per-drawType override;
 * 3. the profile itself.
 *
 * This is the OBJECT form — what a policy editor holds and mutates. The legacy bare-string
 * form is expressed on {@link SeedingPolicy.seedingProfile}, not here: `getSeedPattern` and
 * `structureTemplate` both accept a positioning string where a profile object is expected.
 */
export type PolicySeedingProfile = SeedingProfile & {
  /** Per-drawType overrides, keyed by drawType. Consulted BEFORE the outer profile. */
  drawTypes?: Partial<Record<DrawTypeUnion, SeedingProfile | SeedingProfileUnion>>;
};

/**
 * A SEEDING policy, as the factory actually reads it.
 *
 * This shape was previously undeclared — `PolicyDefinitions` types every policy as
 * `{ [key: string]: any }`, so `seedingProfile.drawTypes` was read by
 * `validateAndDeriveDrawValues` without any type describing it. Consumers that needed
 * the shape had to hand-write a mirror, which is how a mirror comes to drift.
 *
 * Wired into {@link PolicyDefinitions} under `POLICY_TYPE_SEEDING` (#4839, breaking); other
 * policy types remain `{ [key: string]: any }`.
 */
/**
 * An allowance for seeds ABOVE the count `seedsCountThresholds` yields — *additional* seeds, not
 * a larger seed count.
 *
 * The distinction is the whole point. A governing body that protects a returning player does not
 * raise a 128-draw from 32 seeds to 33; it adds a 33rd seed alongside the 32, so that no one is
 * displaced from a seeding slot they earned. The factory's block positioning already gives that
 * for free — `constructPower2Blocks` fills seed blocks in order, so extras consume the NEXT block
 * and the blocks below it are untouched — which is why this is an allowance on the COUNT and
 * nothing more.
 *
 * What this does NOT do, deliberately:
 *
 * - **It does not decide eligibility.** "The player's first eight events of the season" is a
 *   counter across tournaments; the factory sees one `tournamentRecord`. Entitlement is determined
 *   upstream and arrives here recorded, as a {@link SeedingBasisUnion} on the seed assignment.
 * - **It does not vary by draw size.** A body needing different allowances per draw size expresses
 *   that as separate policies, which is also how a body that permits none under one rule book and
 *   some under another expresses THAT — a different policy, resolved through the normal hierarchy.
 * - **It does not police the basis.** `bases` narrows what may CLAIM an additional seed and is
 *   reported by `getAdditionalSeedsAllowance` so a client can build the right control. It is not a
 *   write-time refusal: the count is the binding limit.
 */
export type AdditionalSeedsAllowance = {
  /** How many seeds are permitted above the threshold count. */
  maxCount: number;
  /** Which bases may claim one. Omitted means any basis may. */
  bases?: SeedingBasisUnion[];
};

export type SeedingPolicy = {
  seedsCountThresholds?: SeedsCountThreshold[];
  validSeedPositions?: { ignore?: boolean; strict?: boolean };
  /** The object form, or the legacy bare positioning string the readers still honour. */
  seedingProfile?: PolicySeedingProfile | SeedingProfileUnion;
  /** Seeds permitted ABOVE the threshold count. See {@link AdditionalSeedsAllowance}. */
  additionalSeeds?: AdditionalSeedsAllowance;
  containerByesIgnoreSeeding?: boolean;
  duplicateSeedNumbers?: boolean;
  drawSizeProgression?: boolean;
  policyName?: string;
};

export type ScaleAttributes = {
  eventType?: EventTypeUnion;
  scaleName?: string;
  scaleType: string;
  accessor?: string; // optional - string determining how to access attribute if scaleValue is an object
  ascending?: boolean; // optional - `false` sorts scaled entries highest first (`getScaledEntries`)
};

export type ScaleItem = {
  scaleDate?: string | Date;
  eventType?: EventTypeUnion;
  scaleName: string;
  scaleType: string;
  scaleValue: unknown;
};

export type Flight = {
  manuallyAdded?: boolean; // added with a draw (`addDrawDefinition`) rather than by an automated split
  drawEntries: Entry[]; // entries allocated to target draw
  // the flight's level, fixed when the flight is made: award points are looked up by it, so reordering or deleting
  // draws never renumbers it. Display order is `drawOrder`
  flightNumber: number;
  drawOrder?: number; // display order, written by `updateDrawIdsOrder`; once the flight's draw exists, the draw's `drawOrder` governs
  // custom name for the generated draw; a draw added without a name leaves it unset (`addDrawDefinition`)
  drawName?: string;
  drawId: string; // unique identifier for generating drawDefinitions
  stage?: StageTypeUnion; // set by `addFlight`
  qualifyingPositions?: number; // set by `addFlight`
};

/**
 * LEGACY: links between flights, from flight-based voluntary consolation (removed 2022-04-13). Nothing writes them
 * now; `addDrawDefinition` still refuses a draw whose linked source draw is missing.
 */
export type FlightLink = { source?: { drawId?: string }; target?: { drawId?: string } };

/** Stored as `event.flightProfile` (CODES first-class; the `flightProfile` extension on older records). */
export type FlightProfile = {
  scaleAttributes?: ScaleAttributes;
  splitMethod?: string;
  flights: Flight[];
  links?: FlightLink[];
};

/** A flight as `getFlightProfile` returns it through an engine: a copy, with the draw generated for it attached. */
export type HydratedFlight = Flight & { drawDefinition?: DrawDefinition };

/** `getFlightProfile`'s return through an engine (called with `eventId`): a deep copy whose flights carry their draws. */
export type HydratedFlightProfile = Omit<FlightProfile, 'flights'> & { flights: HydratedFlight[] };

/**
 * Minutes a scheduling timing entry states, by matchUp type. A reader takes the matchUp's own type, else TEAM for a
 * line of a TEAM event, else `default`. `SINGLES_DOUBLES` / `DOUBLES_SINGLES` are recovery minutes when a participant's
 * next matchUp changes type (from SINGLES to DOUBLES, and the reverse).
 */
export type SchedulingMinutes = {
  default?: number;
  SINGLES?: number;
  DOUBLES?: number;
  TEAM?: number;
  SINGLES_DOUBLES?: number;
  DOUBLES_SINGLES?: number;
};

/** Minutes for the categories it names: by `categoryNames`, else `categoryTypes`; an entry naming neither matches any. */
export type SchedulingCategoryTimes = {
  categoryNames?: string[];
  categoryTypes?: string[];
  minutes: SchedulingMinutes;
};

/** A recovery band keyed on measured played minutes; the band without `upTo` is the catch-all. */
export type SchedulingRecoveryBand = {
  upTo?: number;
  minutes: number;
};

export type SchedulingRecoveryTimes = SchedulingCategoryTimes & {
  /** Recovery banded by the measured duration of the previous matchUp; wins over `minutes` when a duration is known. */
  byPlayedMinutes?: SchedulingRecoveryBand[];
};

/** Times used when no format-specific entry matches. */
export type SchedulingDefaultTimes = {
  averageTimes?: SchedulingCategoryTimes[];
  recoveryTimes?: SchedulingRecoveryTimes[];
  /** Rest across a day boundary. Absent means no rule, not zero. */
  overnightTimes?: SchedulingCategoryTimes[];
  /** Minutes between two venues with no stated transit. */
  transitMinutes?: number;
};

export type SchedulingFormatAverageTimes = {
  matchUpFormatCodes: string[];
  averageTimes: SchedulingCategoryTimes[];
};

export type SchedulingFormatRecoveryTimes = {
  matchUpFormatCodes: string[];
  recoveryTimes: SchedulingRecoveryTimes[];
};

/** Most matchUps a participant may play in a day, per matchUp type and in total. */
export type SchedulingDailyLimits = {
  SINGLES?: number;
  DOUBLES?: number;
  TEAM?: number;
  total?: number;
};

/** One participant's daily limits, overriding the policy's `defaultDailyLimits`. */
export type SchedulingParticipantDailyLimits = SchedulingDailyLimits & {
  participantId: string;
};

/**
 * A SCHEDULING policy. Stored, like every policy, in the record's applied policies, resolved for a draw from the
 * draw's policy, else its event's, else the tournament's. Mirrored by the `SchedulingPolicy` definition in the CODES
 * schema (`tournament.schema.json`); `policyDefinitionsSchema.test.ts` keeps the two in step.
 */
export type SchedulingPolicy = {
  policyName?: string;
  /** Whether courts or venues may be modified once matchUps are scheduled on them. */
  allowModificationWhenMatchUpsScheduled?: { courts?: boolean; venues?: boolean };
  defaultTimes?: SchedulingDefaultTimes;
  /**
   * Minutes per scheduling period (Garman's `L`) for a run that does not state one. A run's own `periodLength` wins,
   * then a profile round's own `periodLength`, then this; absent, the schedulers keep their own defaults. A positive
   * number; anything else is ignored.
   */
  defaultPeriodLength?: number;
  defaultDailyLimits?: SchedulingDailyLimits;
  matchUpAverageTimes?: SchedulingFormatAverageTimes[];
  matchUpRecoveryTimes?: SchedulingFormatRecoveryTimes[];
  matchUpDailyLimits?: SchedulingParticipantDailyLimits[];
};

/** A ROUND NAMING policy: how rounds are named and abbreviated. Mirrored by the CODES schema's `RoundNamingPolicy`. */
export type RoundNamingPolicy = {
  policyName?: string;
  namingConventions?: { round?: string; pre?: string };
  /** Round name by the number of matchUps in the round (`1: 'Final'`). */
  roundNamingMap?: { [matchUpsCount: string]: string };
  abbreviatedRoundNamingMap?: { [matchUpsCount: string]: string };
  /** A qualifying structure's final round names, by the number of matchUps. */
  qualifyingFinishMap?: { [matchUpsCount: string]: string };
  affixes?: { roundNumber?: string; preFeedRound?: string; preQualifying?: string };
  /** Prefix for each stage (MAIN, QUALIFYING, CONSOLATION, PLAY_OFF). */
  stageConstants?: Partial<Record<StageTypeUnion, string>>;
};

/**
 * Policies keyed by policy type: what `attachPolicies` takes and `getAppliedPolicies` / `getPolicyDefinitions` return.
 * Each policy type carries its own body. The printing application defines the contents of `print`.
 */
export type PolicyDefinitions = {
  [POLICY_TYPE_ROTATING_PARTNER_TALLY]?: RotatingPartnerTallyPolicy;
  [POLICY_TYPE_VOLUNTARY_CONSOLATION]?: VoluntaryConsolationPolicy;
  [POLICY_TYPE_OFFICIATING_CONFLICT]?: ConflictOfInterestPolicy;
  [POLICY_TYPE_COMPETITIVE_BANDS]?: CompetitiveBandsPolicy;
  [POLICY_TYPE_ROUND_ROBIN_TALLY]?: RoundRobinTallyPolicy;
  [POLICY_TYPE_POSITION_ACTIONS]?: PositionActionsPolicy;
  [POLICY_TYPE_MATCHUP_ACTIONS]?: MatchUpActionsPolicy;
  [POLICY_TYPE_RANKING_POINTS]?: RankingPolicy;
  [POLICY_TYPE_ROUND_NAMING]?: RoundNamingPolicy;
  [POLICY_TYPE_PARTICIPANT]?: ParticipantPolicy;
  [POLICY_TYPE_PROGRESSION]?: ProgressionPolicy;
  [POLICY_TYPE_COMPETITION]?: CompetitionPolicy;
  [POLICY_TYPE_SANCTIONING]?: SanctioningPolicy;
  [POLICY_TYPE_SCHEDULING]?: SchedulingPolicy;
  [POLICY_TYPE_AVOIDANCE]?: AvoidancePolicy;
  [POLICY_TYPE_FEED_IN]?: FeedInPolicy;
  [POLICY_TYPE_SCORING]?: ScoringPolicy;
  [POLICY_TYPE_RATINGS]?: RatingsPolicy;
  [POLICY_TYPE_SEEDING]?: SeedingPolicy;
  [POLICY_TYPE_LADDER]?: LadderPolicy;
  [POLICY_TYPE_AUDIT]?: AuditPolicy;
  [POLICY_TYPE_DRAWS]?: DrawsPolicy;
  [POLICY_TYPE_PRINT]?: PrintPolicy;
};

/** A directive `getExtensionUpdate` returns, to replay an extension on another engine through `executionQueue`. */
export type QueueMethod =
  // `tournamentId` names the one tournament the extension is replayed to; without it every tournament receives it
  | { method: 'addExtension'; params: { extension: Extension; discover: boolean; tournamentId?: string } }
  | { method: 'addEventExtension'; params: { eventId: string; extension: Extension } };

export type RoundProfile = {
  [key: number]: {
    finishingPositionRange: MatchUpFinishingPositionRange;
    pairedDrawPositions: number[][];
    abbreviatedRoundName?: string;
    hasFedDrawPosition?: boolean;
    participantsCount?: number;
    drawPositions?: number[];
    inactiveRound?: boolean;
    feedRoundIndex?: number;
    inactiveCount?: number;
    finishingRound?: number;
    preFeedRound?: boolean;
    matchUpsCount: number;
    roundFactor?: number;
    feedRound?: boolean;
    roundIndex?: number;
    roundNumber: number;
    roundName?: string;
  };
};

export type ParticipantFilters = {
  accessorValues?: { accessor: string; value: any }[];
  participantRoleResponsibilities?: string[];
  participantRoles?: ParticipantRoleUnion[];
  participantTypes?: ParticipantTypeUnion[];
  signInStatus?: SignedInStatusUnion;
  positionedParticipants?: boolean; // boolean - participantIds that are included in any structure.positionAssignments
  eventEntryStatuses?: string[]; // {string[]} participantIds that are in entry.entries with entryStatuses
  drawEntryStatuses?: string[]; // {string[]} participantIds that are in draw.entries or flightProfile.flights[].drawEntries with entryStatuses
  enableOrFiltering?: boolean;
  participantIds?: string[];
  genders?: GenderUnion[];
  eventIds?: string[];
};

export type StructureSortConfig = {
  deprioritizeCompleted?: boolean;
  /** `FINISHING_POSITIONS` or `AGGREGATE_EVENT_STRUCTURES` orders structures by that protocol; otherwise by stage */
  mode?: 'finishingPositions' | 'aggregateEventStructures';
};

/**
 * One person the mocks generators use in place of a generated one (`participantsProfile.personData`). A person
 * without a firstName or lastName, or with a sex other than MALE or FEMALE, or an unknown nationalityCode, is refused.
 * The names become the person's `standardGivenName` and `standardFamilyName`; `participantExtensions` and
 * `participantTimeItems` go on the person's INDIVIDUAL participant.
 */
export type PersonData = {
  firstName?: string;
  lastName?: string;
  /** a string as a profile held in a variable carries it; only MALE and FEMALE are accepted */
  sex?: SexUnion | (string & Record<never, never>);
  nationalityCode?: string;
  birthDate?: string;
  personId?: string;
  extensions?: Extension[];
  participantExtensions?: Extension[];
  participantTimeItems?: TimeItem[];
};

/** How the mocks generators fill participants' addresses: the values given, values weighted by participants, or a count of generated values. */
export type AddressProps = {
  postalCodesCount?: number;
  citiesCount?: number;
  statesCount?: number;
  /** each value with the number of participants that take it */
  postalCodesProfile?: { [postalCode: string]: number };
  citiesProfile?: { [city: string]: number };
  statesProfile?: { [state: string]: number };
  postalCodes?: string[];
  cities?: string[];
  states?: string[];
};

export type TeamKey = {
  participantAttribute?: string;
  addParticipants?: boolean;
  personAttribute?: string;
  teamNames?: string[];
  accessor?: string;
  uuids?: string[];
};

export type ScheduleAnalysis =
  | boolean
  | {
      scheduledMinutesDifference: number;
    };

export type ParticipantsProfile = {
  participantType?: ParticipantTypeUnion;
  scaledParticipantsCount?: number;
  rankingRange?: [number, number];
  nationalityCodesCount?: number;
  scaleAllParticipants?: boolean;
  personExtensions?: Extension[];
  valuesInstanceLimit?: number;
  addressProps?: AddressProps;
  convertExtensions?: boolean;
  participantsCount?: number;
  addParticipants?: boolean;
  withScaleValues?: boolean;
  personAttribute?: string;
  consideredDate?: string;
  withGroupings?: boolean;
  personData?: PersonData[];
  personIds?: string[];
  inContext?: boolean;
  category?: Category;
  withISO2?: boolean;
  withIOC?: boolean;
  teamKey?: TeamKey;
  idPrefix?: string;
  uuids?: string[];
  sex?: SexUnion;

  // Usage via participantsProfile unconfirmed...
  usePublishState?: boolean;
  withStatistics?: boolean;
  withOpponents?: boolean;
  withMatchUps?: boolean;
  withSeeding?: boolean;
  withEvents?: boolean;
  withDraws?: boolean;

  participantFilters?: ParticipantFilters;
  scheduleAnalysis?: ScheduleAnalysis;
  policyDefinitions?: PolicyDefinitions;
};

export type ScheduleVisibilityFilters = {
  visibilityThreshold: string;
  eventIds?: string[];
  drawIds?: string[];
};

export type ContextContent = {
  policies?: PolicyDefinitions;
};

export type ContextProfile = {
  withCompetitiveness?: boolean;
  withScaleValues?: boolean;
  inferGender?: boolean;
  exclude?: string[];
};

type Counters = {
  walkoverWins: number;
  defaultWins: number;
  walkovers: number;
  defaults: number;
  losses: number;
  wins: number;
};

export type ScheduleConflict = {
  priorScheduledMatchUpId: string;
  matchUpIdWithConflict: string;
};

export type LineParticipation = {
  collectionPosition: number;
  collectionId?: string;
  won: boolean;
};

export type StructureParticipation = {
  lineParticipation?: LineParticipation[];
  /** the stage of the participant's matchUps in the structure; a matchUp may be without one */
  rankingStage?: StageTypeUnion;
  walkoverWinCount: number;
  defaultWinCount: number;
  /** the stageSequence of the participant's matchUps in the structure; a matchUp may be without one */
  stageSequence?: number;
  structureId: string;
  winCount: number;
  drawId: string;
  /** Round robin group stage only (withRankingProfile): the participant's resolved place within their group. */
  groupOrder?: number;
  /** Round robin group stage only (withRankingProfile): the number of positions in that group. */
  groupSize?: number;
};

type ParticipantStatistic = NonNullable<HydratedParticipant['statistics']>[number];
type ParticipantOpponent = NonNullable<HydratedParticipant['opponents']>[number];
type ParticipantMatchUp = NonNullable<HydratedParticipant['matchUps']>[number];
type ParticipantEvent = NonNullable<HydratedParticipant['events']>[number];
type ParticipantDraw = NonNullable<HydratedParticipant['draws']>[number];

export type MappedParticipant = {
  structureParticipation: { [key: string]: StructureParticipation } | StructureParticipation[];
  /** keyed by matchUpId for the aggregation step, and returned as an array */
  potentialMatchUps: {
    [matchUpId: string]: { tournamentId?: string; matchUpId: string; eventId?: string; drawId?: string };
  };
  scheduleConflicts: { [key: string]: ScheduleConflict };
  scheduleItems: NonNullable<HydratedParticipant['scheduleItems']>;
  /** the participant, with its groupings always present */
  participant: HydratedParticipant &
    Required<
      Pick<
        HydratedParticipant,
        'groupParticipantIds' | 'pairParticipantIds' | 'teamParticipantIds' | 'groups' | 'teams'
      >
    >;
  // NOTE: for the following an Object is used for the aggregation step and the reuslt is returned as an array
  statistics: { [statCode: string]: ParticipantStatistic } | ParticipantStatistic[];
  opponents: { [participantId: string]: ParticipantOpponent } | ParticipantOpponent[];
  /** an individual's partner in each PAIR it belongs to: partner participantId by pair participantId, and back */
  pairIdMap: { [participantId: string]: string };
  matchUps: { [matchUpId: string]: ParticipantMatchUp } | ParticipantMatchUp[];
  events: { [eventId: string]: ParticipantEvent } | ParticipantEvent[];
  draws: { [drawId: string]: ParticipantDraw } | ParticipantDraw[];
  counters: Counters & {
    [DOUBLES_EVENT]: Counters;
    [SINGLES_EVENT]: Counters;
    [TEAM_EVENT]: Counters;
  };
};

export type ParticipantMap = { [key: string]: MappedParticipant };

/**
 * One status channel of an event's publish state (the `PUBLISH.STATUS` time item holds one per status, `PUBLIC` by
 * default), as `publishEvent` and `setEventDisplay` write it and the publishing queries read it. Open: a provider may
 * write keys of its own through the same time item.
 */
export type EventPublishStatus = {
  drawDetails?: { [drawId: string]: DrawPublishingDetails };
  /** the earlier form, read when `drawDetails` is absent: the drawIds published */
  drawIds?: string[];
  displaySettings?: {
    /** keyed by drawId, with `default` for a draw that has none of its own */
    draws?: { [drawId: string]: { scheduleDetails?: PublishedScheduleDetail[]; [key: string]: unknown } };
    [key: string]: unknown;
  };
  /** the published seeding (`publishEventSeeding`) */
  seeding?: EventPublishedSeeding;
  [key: string]: unknown;
};

/** The scale names `publishEventSeeding` publishes: a list, or a map keyed as the caller chooses. */
type SeedingScaleNames = string[] | { [key: string]: string };

/**
 * `EventPublishStatus.seeding`. publishEventSeeding stores `seedingScaleNames` as a map (a list is keyed by the names
 * themselves); a record written by an earlier version may hold a list, and every reader accepts both.
 */
export type EventPublishedSeeding = {
  published?: boolean;
  drawIds?: string[];
  seedingScaleNames?: SeedingScaleNames;
  stageSeedingScaleNames?: { [stage: string]: string };
};

/** Which schedule attributes a published view shows (`true`) or excises (`false`), on the dates given (all dates when none). */
export type PublishedScheduleDetail = { attributes?: { [attribute: string]: boolean }; dates?: string[] };

/**
 * The result a call writes on a matchUp (`setMatchUpStatus`): a status, a winner, a score, the format the score is
 * read in, and the matchUp's status reasons. `generateOutcome` and `generateOutcomeFromScoreString` return one.
 */
export type MatchUpOutcome = {
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  score?: Score;
  matchUpFormat?: string;
  /** the match-level status reason */
  matchUpStatusCode?: string;
  /** the side-level status reasons, keyed by side */
  sideStatusCodes?: { 1?: string; 2?: string };
  /** clears the matchUp's status reasons; reasons given in the same outcome are written after the clear */
  clearStatusCodes?: boolean;
};

/** The scheduling dependencies of each matchUp, keyed by matchUpId, as `getMatchUpDependencies` returns them. */
export type MatchUpDependencies = {
  [matchUpId: string]: {
    /** the matchUps that must be played before this one */
    matchUpIds?: string[];
    /** the matchUps that follow from this one */
    dependentMatchUpIds?: string[];
    participantIds?: string[];
    sources?: string[][];
  };
};

/**
 * A schedule as the scheduling calls take it: `courtOrder` may be a string holding an integer, which they convert;
 * `timeOrder: null` removes the matchUp's order within its time block.
 */
export type MatchUpScheduleRequest = Omit<MatchUpScheduleItems, 'courtOrder' | 'timeOrder'> & {
  courtOrder?: number | string;
  timeOrder?: number | null;
};

/** One matchUp's schedule in a bulk scheduling call; a detail without a `tournamentId` is found by its matchUpId. */
export type MatchUpScheduleDetail = {
  matchUpId: string;
  tournamentId?: string;
  schedule?: MatchUpScheduleRequest;
};

/**
 * One round target's qualifying structures, as the draw generators read it: `roundTarget` is the MAIN round the
 * qualifiers enter; absent means 1. Each profile's resolved roundTarget must be distinct. Each structure profile is
 * one qualifying stage (the mocks' `drawProfiles[].qualifyingProfiles`).
 */
export type QualifyingProfile = MockQualifyingProfile;

/** A matchUp named by the ids that locate it, as `getMatchUpContextIds` returns them. */
export type MatchUpContextIds = {
  matchUpId: string;
  tournamentId: string;
  structureId?: string;
  eventId?: string;
  drawId?: string;
};

/** An entry with its participant's scale item spread onto it, as `getScaledEntries` returns it. */
export type ScaledEntry = Omit<Partial<Entry>, 'scaleValue'> & Partial<ScaleItem> & { participantId: string };

/** Orders scaled entries, as an `Array.prototype.sort` comparator does. */
export type ScaleSortMethod = (a: ScaledEntry, b: ScaledEntry) => number;

export type GetMatchUpsArgs = {
  scheduleVisibilityFilters?: ScheduleVisibilityFilters;
  /** Internal: lookups shared within one read (see hydrationCache.ts). Never hold one across calls. */
  hydrationCache?: HydrationCache;
  tournamentAppliedPolicies?: PolicyDefinitions;
  participantsProfile?: ParticipantsProfile;
  participants?: (Participant | HydratedParticipant)[];
  policyDefinitions?: PolicyDefinitions;
  /** keys of the caller's own, added to every matchUp returned */
  context?: Record<string, unknown>;
  contextFilters?: MatchUpFilters;
  matchUpFilters?: MatchUpFilters;
  contextContent?: ContextContent;
  participantMap?: ParticipantMap;
  hydrateParticipants?: boolean;
  tournamentRecord?: Tournament;
  contextProfile?: ContextProfile;
  drawDefinition?: DrawDefinition;
  afterRecoveryTimes?: boolean;
  useParticipantMap?: boolean;
  usePublishState?: boolean;
  nextMatchUps?: boolean;
  tournamentId?: string;
  publishStatus?: EventPublishStatus;
  /** with `usePublishState`: the publish status key the event's publish state is read under (default PUBLIC) */
  status?: string;
  inContext?: boolean;
  event?: Event;
};

/**
 * The params that make a matchUp getter return hydrated matchUps: `inContext: true`, or `nextMatchUps: true`, whose
 * `winnerTo` / `loserTo` / `sidesTo` / `potentialParticipants` exist only on a hydrated matchUp, so it hydrates
 * whatever `inContext` says. A filter answered from context (`contextFilters`, `readyToScore`) does not: the matchUps
 * it selects are returned as the caller asked for them.
 */
export type HydratingSelector = { inContext: true } | { nextMatchUps: true };

/** `HydratingSelector` for a getter that hydrates unless asked `inContext: false`. */
export type HydratingByDefaultSelector = { inContext?: true } | { nextMatchUps: true };

/** keyed by a GROUP or TEAM participantId; each entry keeps the attributes the participant privacy policy allows */
export type GroupInfo = {
  [participantId: string]: {
    participantName?: string;
    /** absent when the participant privacy policy does not permit it; the entry's key is the participantId */
    participantId?: string;
  };
};

export type GroupsMatchUpsResult<M extends MatchUp = GroupedMatchUp> = {
  abandonedMatchUps?: M[];
  completedMatchUps?: M[];
  upcomingMatchUps?: M[];
  participants?: HydratedParticipant[];
  pendingMatchUps?: M[];
  byeMatchUps?: M[];
  matchUpsMap?: MatchUpsMap;
  matchUpsCount?: number;
  groupInfo?: GroupInfo;
  success?: boolean;
  error?: ErrorType;
};

export type ExitProfiles = { [key: string]: string[] };

type MinutesMapping = {
  categoryNames: string[];
  minutes: SchedulingMinutes;
};

/**
 * @deprecated No engine method reads or returns this shape. The schedule timing the matchUp getters take is
 * `ResolvedScheduleTiming`: what `getScheduleTiming` resolves, `ReturnType<typeof getScheduleTiming>['scheduleTiming']`.
 */
export type ScheduleTiming = {
  matchUpRecoveryTimes: {
    [key: string]: {
      recoveryTiming: MinutesMapping[];
      matchUpFormatCodes: string[];
    };
  }[];
  matchUpAverageTimes: {
    [key: string]: {
      [key: string]: {
        averageTiming: MinutesMapping[];
        matchUpFormatCodes: string[];
      };
    };
  }[];
};

export type Substitution = {
  previousParticipantId: string;
  substitutionOrder: number;
  participantId: string;
};

/**
 * A structure-naming map for generated playoff structures. `abbreviation` is optional: the generators read it with
 * `?.` and the structure's `structureAbbreviation` is optional, so a name alone — what the Add playoffs dialog sends —
 * is a complete entry. It was declared required, and three typed call sites cast to send a name.
 */
export type PlayoffAttributes = {
  [key: string | number]: { name: string; abbreviation?: string };
};

/**
 * A structure-naming map keyed by finishing-position range (e.g. `'1-4'`).
 *
 * {@link PlayoffAttributes} with an optional `structureId`, which pins the generated
 * structure's id rather than letting the generator mint one.
 */
export type NamingEntry = {
  [key: string]: { name: string; abbreviation?: string; structureId?: string };
};

/**
 * Arguments for playoff structure generation within generateDrawDefinition().
 *
 * All fields except `roundPlayoffs` are passed directly to addPlayoffStructures().
 *
 * `roundPlayoffs` enables recursive nesting: each key is a source round number
 * from the current level, and its value is a WithPlayoffsArgs that defines
 * sub-playoff structures attached to the structure created from that round's losers.
 *
 * Example — full COMPASS (8 structures) in one call:
 * ```
 * withPlayoffs: {
 *   roundProfiles: [{ 1: 1 }, { 2: 1 }, { 3: 1 }],
 *   playoffAttributes: { '0-1': { name: 'West', abbreviation: 'W' }, ... },
 *   roundPlayoffs: {
 *     1: {  // children of West
 *       roundProfiles: [{ 1: 1 }, { 2: 1 }],
 *       playoffAttributes: { '0-1': { name: 'South', abbreviation: 'S' }, ... },
 *       roundPlayoffs: {
 *         1: { roundProfiles: [{ 1: 1 }], playoffAttributes: { '0-1': { name: 'Southeast', abbreviation: 'SE' } } },
 *       },
 *     },
 *     2: { roundProfiles: [{ 1: 1 }], playoffAttributes: { '0-1': { name: 'Northwest', abbreviation: 'NW' } } },
 *   },
 * }
 * ```
 */
export type WithPlayoffsArgs = {
  roundProfiles?: { [key: number]: number }[];
  playoffAttributes?: PlayoffAttributes;
  playoffStructureNameBase?: string;
  addNameBaseToAttributeName?: boolean;
  finishingPositionNaming?: NamingEntry;
  finishingPositionLimit?: number;
  playoffPositions?: number[];
  roundOffsetLimit?: number;
  exitProfileLimit?: boolean;
  roundNumbers?: number[];
  /** Recursive child playoffs keyed by source round number from this level's structure. */
  roundPlayoffs?: {
    [roundNumber: number]: WithPlayoffsArgs;
  };
};

export type LineUp = TeamCompetitor[];

export type StructureProfile = {
  distanceFromMain?: number;
  drawSources: string[];
  drawTargets: string[];
  progeny?: string[];
  sources: string[];
  targets: string[];
  rootStage?: StageTypeUnion;
  stage?: StageTypeUnion;
};

export type IdCollections = {
  groupParticipants: string[];
  pairParticipants: string[];
  teamParticipants: string[];
};

type Request = {
  requestType: string;
  requestId: string;
  startTime: string;
  endTime: string;
  date: string;
};
export type PersonRequests = {
  [key: string]: Request[];
};

export type AddScheduleAttributeArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  removePriorValues?: boolean;
  disableNotice?: boolean;
  matchUpId: string;
  event?: Event;
  /** a schedule plan's working copy of the matchUp, written in its place; internal (a caller's `matchUp` is never written) */
  workingMatchUp?: MatchUp;
};

export type MatchUpFilters = {
  matchUpStatuses?: MatchUpStatusUnion[];
  excludeMatchUpStatuses?: string[];
  hasParticipantsCount?: number;
  isCollectionMatchUp?: boolean;
  matchUpFormats?: string[];
  roundPositions?: number[];
  hasWinningSide?: boolean;
  collectionIds?: string[];
  roundNumbers?: number[];
  isMatchUpTie?: boolean;
  matchUpFormat?: string;
  matchUpIds?: string[];
  roundNames?: string[];

  // only applies to inContext matchUps and only when processContext boolean is true
  processContext?: boolean;

  stageSequences?: (string | number)[];
  scheduledDates?: string[];
  participantIds?: string[];
  stages?: StageTypeUnion[];
  tournamentIds?: string[];
  matchUpTypes?: string[];
  structureIds?: string[];
  scheduledDate?: string;
  readyToScore?: boolean;
  courtIds?: string[];
  eventIds?: string[];
  venueIds?: string[];
  drawIds?: string[];

  filterMatchUpTypes?: boolean;
  filterMatchUpIds?: boolean;
};

/**
 * A pairing SHAPE applied by round generation, as distinct from a draw structure. `ROUND_ROBIN` pairs every
 * entrant with every other entrant once per encounter; `encounters: 2` is a double round robin, `3` a
 * triple. `mirrored` (default true) swaps side order on alternating encounters, making a double round robin
 * home-and-home. A `roundsCount` alongside a pairingProfile truncates the schedule to a PARTIAL round robin
 * and is rejected if it exceeds the rounds the shape can supply.
 */
export type PairingProfile = {
  shape: string;
  encounters?: number;
  mirrored?: boolean;
};

export type GenerateDrawDefinitionArgs = {
  /** Requested limits, bounded by the sanction record overrideLimits. */
  constraintOverrides?: { drawSize?: number; maxWildcards?: number; maxAlternates?: number; maxQualifiers?: number };
  /**
   * Passed through to the drawType's generator: `groupSize` for ROUND_ROBIN and ROUND_ROBIN_WITH_PLAYOFF,
   * `playoffGroups` for ROUND_ROBIN_WITH_PLAYOFF.
   */
  structureOptions?: { groupSize?: number; [key: string]: unknown };
  automated?: boolean | { seedsOnly: boolean };
  playoffAttributes?: PlayoffAttributes;
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  voluntaryConsolation?: {
    structureAbbreviation?: string;
    structureName?: string;
    structureId?: string;
  };
  enforceMinimumDrawSize?: boolean;
  /**
   * Defaults to `true`. When `true`, a requested `seedsCount` is clamped down to the maximum the
   * active seeding policy's `seedsCountThresholds` allow for the draw size and participant count.
   * Set `false` to let an explicit `seedsCount` stand above that threshold — an operator override
   * of the policy, not of the structure. The structural limits still apply either way:
   * `seedsCount` is capped at the stage's entry count and at `drawSize`, and exceeding the
   * structure's position count raises `SEEDSCOUNT_GREATER_THAN_DRAW_SIZE`.
   */
  enforcePolicyLimits?: boolean;
  ignoreAllowedDrawTypes?: boolean;
  qualifyingPlaceholder?: boolean;
  considerEventEntries?: boolean; // defaults to true; look for entries in event.entries when drawEntries not provided
  /** the profile object, or its positioning as a bare string (`'WATERFALL'`, `'CLUSTER'`, ...) */
  seedingProfile?: SeedingProfile | SeedingProfileUnion;
  /** the scale the event's entries are seeded by */
  seedingScaleName?: string;
  /**
   * A draw is generated from its MAIN stage, the only `stage` accepted; any other is refused with INVALID_STAGE.
   * A qualifying-only draw is `qualifyingOnly` with `qualifyingProfiles`.
   */
  stage?: StageTypeUnion;
  hydrateCollections?: boolean;
  /** absent, a draw is generated from the event alone, with no tournament participants to position by */
  tournamentRecord?: Tournament;
  matchUpType?: EventTypeUnion;
  hydrateRoundNames?: boolean;
  /** AD_HOC: permit a roundsCount of up to (entrants - 1) * 2, replaying pairings a second time */
  enableDoubleRobin?: boolean;
  /** AD_HOC: apply a pairing shape to round generation (see {@link PairingProfile}) */
  pairingProfile?: PairingProfile;
  /** true or false for every draw type, or the size below which this draw type is coerced */
  drawTypeCoercion?: boolean | number;
  /** ADAPTIVE: how many levels of child structures are generated (default 3); other draw types ignore it */
  roundOffsetLimit?: number;
  ignoreStageSpace?: boolean;
  qualifyingProfiles?: QualifyingProfile[];
  /**
   * How qualifying profiles sharing a roundTarget share the qualifying pool: SEEDED (split by `scaleAttributes` with
   * `splitMethod`), RANDOM (shuffled with `random`; seeds kept apart) or OPERATOR (nobody positioned). Profiles naming
   * `participantIds` take those. Default: SEEDED when `scaleAttributes` are given, otherwise RANDOM.
   */
  qualifyingGroupMethod?: string;
  /** SEEDED qualifying groups: SPLIT_SHUTTLE (default), SPLIT_WATERFALL or SPLIT_LEVEL_BASED, as flights are split */
  splitMethod?: string;
  /** SEEDED qualifying groups: the scale the pool is ordered by; with RANDOM, the scale that keeps seeds apart */
  scaleAttributes?: ScaleAttributes;
  drawMatic?: DrawMaticArgs;
  qualifyingOnly?: boolean;
  drawType?: DrawTypeUnion;
  enforceGender?: boolean;
  processCodes?: string[];
  matchUpFormat?: string;
  structureName?: string;
  tieFormatName?: string;
  tieFormat?: TieFormat;
  withPlayoffs?: WithPlayoffsArgs;
  drawEntries?: Entry[];
  roundsCount?: number;
  seedsCount?: number;
  placeByes?: boolean;
  drawName?: string;
  drawSize?: number;
  idPrefix?: string;
  isMock?: boolean;
  random?: () => number;
  targetMatchUpIds?: TargetMatchUpId[];
  /** one id for each structure the generation mints, taken from the end; a pool too short is refused */
  structureUuids?: string[];
  /** one id for each matchUp the generation mints (tieMatchUps included), taken from the end; too short is refused */
  matchUpUuids?: string[];
  /** one id for each collectionId the tieFormat lacks; a pool too short is refused */
  tieFormatUuids?: string[];
  drawId?: string;
  event: Event;
};

export type TargetMatchUpId = {
  matchUpId: string;
  roundNumber: number;
  roundPosition: number;
  stage?: string;
  stageSequence?: number;
  exitProfile?: string;
  structureId?: string;
};

export type DrawMaticArgs = {
  adHocRatings?: { [key: string]: number };
  restrictRoundsCount?: boolean;
  restrictEntryStatus?: boolean;
  /** where the round's participants (and their ratings) are read from; without one no ratings are read */
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  enableDoubleRobin?: boolean;
  generateMatchUps?: boolean;
  eventType?: EventTypeUnion;
  salted?: number | boolean;
  participantIds?: string[];
  dynamicRatings?: boolean;
  convertToELO?: boolean;
  refreshDynamic?: boolean;
  /** pair each round by the candidate whose largest rating gap is smallest, rather than by overall pairing value */
  minimizeDelta?: boolean;
  encounterValue?: number;
  sameTeamValue?: number; // only required if not present in ratingsParameters.ts
  scaleAccessor?: string;
  maxIterations?: number;
  matchUpIds?: string[];
  structure?: Structure;
  roundsCount?: number;
  structureId?: string;
  random?: () => number;
  scaleName?: string; // can be custom rating name to seed dynamic ratings
  idPrefix?: string;
  isMock?: boolean;
  event: Event;
};

/** a success that still has something to say — the draw is right, and the client may want to act */
export type ResultWarning = {
  code: string;
  matchUpIds?: string[];
  setNumbers?: number[];
  eventId?: string;
  drawId?: string;
  /** the error behind the warning, where something was left undone because of one */
  error?: ErrorType;
  info?: unknown;
};

/** an entry draw generation left out, and why: the error addDrawEntry reported for it */
export type EntryNotPlaced = {
  participantId: string;
  entryStatus?: string;
  entryStage?: string;
  reason: string;
};

/** ENTRIES_NOT_PLACED: the entries of one stage that draw generation left out because the stage was full */
export type EntriesNotPlacedWarning = ResultWarning & {
  entries: EntryNotPlaced[];
  participantIds: string[];
  drawSize: number;
  message: string;
  count: number;
  stage: string;
};

export type ResultType = {
  /** what the method knew when it refused or warned; read a key only after checking it holds what you expect */
  context?: Record<string, unknown>;
  warnings?: ResultWarning[];
  stack?: string | string[];
  errors?: string[];
  error?: ErrorType;
  success?: boolean;
  valid?: boolean;
  /** a human-readable or structured note on the result; its shape is the method's own */
  info?: unknown;
};

export type MappedMatchUps = {
  [key: string]: {
    matchUps: HydratedMatchUp[] | MatchUp[] | undefined;
    itemStructureIds: string[];
    structureName?: string;
  };
};

export type MatchUpsMap = {
  mappedMatchUps: MappedMatchUps;
  drawMatchUps: MatchUp[];
};

export type Tally = [number, number];

export type ScheduledMatchUpArgs = {
  visibilityThreshold?: string;
  timeStamp?: string;
  schedule?: MatchUpSchedule;
  matchUp?: MatchUp;
};

/** A prepared doubles pair, including the id used when its generation is replayed. */
export type GeneratedPair = {
  participantId: string;
  individualParticipantIds: string[];
  participantRole: 'COMPETITOR';
  participantType: 'PAIR';
};
