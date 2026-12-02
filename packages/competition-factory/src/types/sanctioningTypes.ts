import type { OfficialRoleSubtype } from './officiatingTypes';
import type { PresenceRules } from './presencePolicyTypes';
import type {
  Category,
  CountryCodeUnion,
  DisciplineUnion,
  DrawTypeUnion,
  EventTypeUnion,
  Extension,
  GenderUnion,
  IndoorOutdoorUnion,
  MonetaryAmount,
  Organisation,
  ParticipantRoleUnion,
  PrizeMoney,
  RegistrationEntryFee,
  RegistrationProfile,
  SurfaceCategoryUnion,
  TieFormat,
  TierClassification,
  TimeItem,
  TournamentLevelUnion,
  UnifiedEventID,
  WheelchairClassUnion,
} from './tournamentTypes';

// ---------------------------------------------------------------------------
// Status & State Machine
// ---------------------------------------------------------------------------

export const SanctioningStatusEnum = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  CONDITIONALLY_APPROVED: 'CONDITIONALLY_APPROVED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
  MODIFICATION_REQUESTED: 'MODIFICATION_REQUESTED',
  ACTIVE: 'ACTIVE',
  POST_EVENT: 'POST_EVENT',
  CLOSED: 'CLOSED',
  ISSUES_FLAGGED: 'ISSUES_FLAGGED',
} as const;

export type SanctioningStatus = (typeof SanctioningStatusEnum)[keyof typeof SanctioningStatusEnum];

export const EndorsementStatusEnum = {
  PENDING: 'PENDING',
  ENDORSED: 'ENDORSED',
  DECLINED: 'DECLINED',
  NOT_REQUIRED: 'NOT_REQUIRED',
} as const;

export type EndorsementStatus = (typeof EndorsementStatusEnum)[keyof typeof EndorsementStatusEnum];

export const AmendmentStatusEnum = {
  PROPOSED: 'PROPOSED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;

export type AmendmentStatus = (typeof AmendmentStatusEnum)[keyof typeof AmendmentStatusEnum];

export const ComplianceStatusEnum = {
  NOT_APPLICABLE: 'NOT_APPLICABLE',
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLIANT: 'COMPLIANT',
  ISSUES_FLAGGED: 'ISSUES_FLAGGED',
} as const;

export type ComplianceStatus = (typeof ComplianceStatusEnum)[keyof typeof ComplianceStatusEnum];

export const ComplianceItemStatusEnum = {
  PENDING: 'PENDING',
  SUBMITTED: 'SUBMITTED',
  VERIFIED: 'VERIFIED',
  OVERDUE: 'OVERDUE',
  WAIVED: 'WAIVED',
} as const;

export type ComplianceItemStatus = (typeof ComplianceItemStatusEnum)[keyof typeof ComplianceItemStatusEnum];

export const SanctioningRelationshipEnum = {
  PRIMARY: 'PRIMARY',
  SECONDARY: 'SECONDARY',
  INDEPENDENT: 'INDEPENDENT',
} as const;

export type SanctioningRelationship = (typeof SanctioningRelationshipEnum)[keyof typeof SanctioningRelationshipEnum];

export const AmendmentSeverityEnum = {
  MINOR: 'MINOR',
  SUBSTANTIAL: 'SUBSTANTIAL',
} as const;

export type AmendmentSeverity = (typeof AmendmentSeverityEnum)[keyof typeof AmendmentSeverityEnum];

// ---------------------------------------------------------------------------
// Core Record
// ---------------------------------------------------------------------------

export interface SanctioningRecord {
  sanctioningId: string;
  status: SanctioningStatus;
  version: number;

  // Temporal
  createdAt: string;
  updatedAt: string;
  submittedAt?: string;
  reviewedAt?: string;
  approvedAt?: string;

  // Who
  applicant: Applicant;
  endorsement?: Endorsement; // convenience accessor — first endorsement (backward compat)
  endorsements?: Endorsement[]; // full multi-level endorsement chain
  reviewer?: Reviewer;

  // What
  proposal: TournamentProposal;

  // Governance
  governingBodyId: string;
  governingBody?: Organisation;
  /**
   * The federation grade applied for, e.g. `{ system: 'ITF', value: 'W50' }`.
   *
   * Structured as a {@link TierClassification} — the same type a tournament's `tournamentTier` uses —
   * so `activateFromSanctioning` assigns it across rather than mapping, and ranking-points resolution
   * (`tierToLevel[system][value]`) works on a sanctioned tournament with no translation layer.
   *
   * `numericRank` is deliberately NOT populated by sanctioning. A sanctioning policy's `tierLevel`
   * runs OPPOSITE to `numericRank` ("lower = more prestigious"): in the ITF ladder M15/W15 is
   * `tierLevel: 1` and is the BOTTOM rung. Deriving one from the other would invert prestige in both
   * `getEventRankingPoints` and `getTierMovement`; an absent value is already handled by both.
   */
  sanctioningTier?: TierClassification;

  // Provider (the operator/club that owns this application)
  applicantProviderId?: string;

  // Policy
  sanctioningPolicy?: string;
  policyVersion?: string;
  policySnapshot?: SanctioningPolicy;

  // Multi-organisation
  linkedSanctioningIds?: string[];
  parentSanctioningId?: string;
  sanctioningRelationship?: SanctioningRelationship;

  // Workflow
  conditions?: Condition[];
  reviewNotes?: ReviewNote[];
  amendments?: Amendment[];
  statusHistory?: StatusTransition[];

  // Post-event
  compliance?: ComplianceRecord;

  extensions?: Extension[];
  timeItems?: TimeItem[];
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export interface Applicant {
  organisationId?: string;
  organisationName?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  credentials?: Credential[];
  extensions?: Extension[];
}

export interface Credential {
  credentialType: string;
  credentialId?: string;
  issuedBy?: string;
  issuedDate?: string;
  expirationDate?: string;
  verified?: boolean;
}

export interface Endorsement {
  status: EndorsementStatus;
  endorserId?: string;
  endorserName?: string;
  endorsedAt?: string;
  declinedAt?: string;
  declineReason?: string;
  endorserNotes?: string;
  endorserContact?: PersonReference;
  conditions?: string[];
  endorsementLevel?: number; // 1 = first required, 2 = second, etc.
  prerequisiteEndorserId?: string; // must be endorsed before this one can proceed
  extensions?: Extension[];
}

export interface PersonReference {
  personName?: string;
  email?: string;
  phone?: string;
  role?: string;
  certificationLevel?: string;
}

export interface Reviewer {
  reviewerId?: string;
  reviewerName?: string;
  extensions?: Extension[];
}

// ---------------------------------------------------------------------------
// Tournament Proposal
// ---------------------------------------------------------------------------

export interface TournamentProposal {
  tournamentName: string;
  formalName?: string;
  promotionalName?: string;

  // Classification
  //
  // The sanctioned tier is NOT here: it lives on the SanctioningRecord as `sanctioningTier`, which is
  // the single home. A proposal-level copy was declared here and never assigned by any path, production
  // or test, while the amendment machinery listed it as amendable — so amendments wrote a field nothing
  // read. If a per-proposal tier is genuinely wanted later, add it back deliberately, with a writer.
  tournamentLevel?: TournamentLevelUnion;
  discipline?: DisciplineUnion;

  // When & Where
  proposedStartDate: string;
  proposedEndDate: string;
  hostCountryCode?: CountryCodeUnion;
  venues?: VenueProposal[];
  /**
   * Transit between the places played at, as the sanctioning body states it (scheduling-pipeline.md § 3.4): keyed by
   * `facilityId`, the identity that survives activation (a proposal's own venueIds are replaced by the canonical venues).
   * Activation states it for every pair of the two facilities' venues as a sanctioned floor.
   */
  venueTransits?: FacilityTransitProposal[];
  indoorOutdoor?: IndoorOutdoorUnion;
  surfaceCategory?: SurfaceCategoryUnion;
  localTimeZone?: string;

  // Events
  events: EventProposal[];

  // Financial
  totalPrizeMoney?: PrizeMoney[];
  entryFees?: EntryFee[];
  /**
   * The levy the authority charges to sanction the competition.
   *
   * A {@link MonetaryAmount}, not `PrizeMoney`. `PrizeMoney` is an AWARD with provenance — money
   * paid OUT to competitors — and it happened to carry the right primitive fields, which is why the
   * mismatch went unnoticed. A sanction fee is money paid IN by the organiser.
   */
  sanctionFee?: MonetaryAmount;

  // Personnel
  officials?: OfficialProposal[];
  tournamentDirector?: PersonReference;
  referee?: PersonReference;

  // Compliance
  insuranceCertificate?: DocumentReference;
  safetyPlan?: DocumentReference;
  medicalPlan?: DocumentReference;
  antiCorruptionCompliance?: boolean;
  safeguardingCompliance?: boolean;

  // Registration
  /**
   * Tournament id assigned at open-registration — BEFORE the tournamentRecord exists — so
   * public registration (courthive-public) can reference the tournament by id and people can
   * register/onboard against a proposal that has not yet been activated.
   * `activateFromSanctioning` reuses this id (falling back to a fresh UUID) when it materializes
   * the tournamentRecord. See planning/PUBLIC_REGISTRATION_AND_ONBOARDING.md.
   */
  tournamentId?: string;
  registrationProfile?: RegistrationProfile;

  // Calendar
  calendarSection?: string;
  calendarConflictCheck?: boolean;

  extensions?: Extension[];
}

export interface EventProposal {
  eventProposalId?: string;
  // Stable eventId assigned at open-registration (openProposalRegistration) and REUSED by
  // activateFromSanctioning, so a registration keyed to this event survives activation as an
  // id-join rather than a fragile event-name match. Mirrors proposal.tournamentId reuse.
  eventId?: string;
  eventName: string;
  eventType: EventTypeUnion;
  gender?: GenderUnion;
  category?: Category;

  // Draw constraints
  drawType?: DrawTypeUnion;
  allowedDrawTypes?: DrawTypeUnion[];
  drawSize?: number;
  qualifyingDrawSize?: number;

  // Format
  matchUpFormat?: string;
  allowedMatchUpFormats?: string[];
  tieFormat?: TieFormat;

  // Surface / conditions
  indoorOutdoor?: IndoorOutdoorUnion;
  surfaceCategory?: SurfaceCategoryUnion;

  // Financial
  prizeMoney?: PrizeMoney[];

  // Wheelchair
  wheelchairClass?: WheelchairClassUnion;

  /**
   * The event's identity in OTHER organisations' systems, carried INBOUND on the proposal
   * and copied onto the activated event by `activateFromSanctioning`. Mirrors the
   * record-side `Event.eventOtherIds` exactly, so a sanction originating outside this
   * ecosystem keeps its own tournamentId/eventId through activation and an integration
   * layer can address results back to it.
   *
   * An entry flagged `isOrigin` names the sanctioning source. When the proposal supplies
   * none, activation stamps the sanctioning body's own identity as the origin — so a
   * locally sanctioned tournament is queryable by origin on the same terms.
   */
  eventOtherIds?: UnifiedEventID[];

  extensions?: Extension[];
}

export interface VenueProposal {
  venueName: string;
  venueId?: string;
  address?: string;
  city?: string;
  state?: string;
  countryCode?: CountryCodeUnion;
  numberOfCourts?: number;
  surfaceCategory?: SurfaceCategoryUnion;
  indoorOutdoor?: IndoorOutdoorUnion;
  coordinates?: Coordinates;
  extensions?: Extension[];
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

/**
 * @deprecated Use {@link RegistrationEntryFee}, which this now aliases; removed in 8.0.0.
 *
 * `EntryFee` was a byte-identical duplicate of `RegistrationEntryFee` — same five fields, same
 * meaning, two declarations. Retained as an alias rather than deleted because it is a PUBLIC export
 * of this package: removing it would fail `verify:surface` and would not be a minor release.
 * Remove in the next major if still unused.
 */
export type EntryFee = RegistrationEntryFee;

export interface OfficialProposal {
  /** Matched exactly against `PersonnelRole.roleName`. */
  role: PersonnelRoleCode;
  personName?: string;
  certificationLevel?: string;
  certificationBody?: string;
  extensions?: Extension[];
}

export interface DocumentReference {
  documentType: string;
  documentId?: string;
  documentUrl?: string;
  uploadedAt?: string;
  verified?: boolean;
  extensions?: Extension[];
}

// ---------------------------------------------------------------------------
// Workflow Objects
// ---------------------------------------------------------------------------

export interface Condition {
  conditionId: string;
  description: string;
  met: boolean;
  metAt?: string;
  metNotes?: string;
  createdAt?: string;
  extensions?: Extension[];
}

export interface ReviewNote {
  noteId: string;
  reviewerId?: string;
  reviewerName?: string;
  note: string;
  createdAt: string;
  extensions?: Extension[];
}

export interface StatusTransition {
  fromStatus: SanctioningStatus;
  toStatus: SanctioningStatus;
  transitionedAt: string;
  transitionedBy?: string;
  reason?: string;
}

export interface Amendment {
  amendmentId: string;
  status: AmendmentStatus;
  proposedAt: string;
  resolvedAt?: string;
  proposedBy?: string;
  reviewerNotes?: string;
  changes: ProposalChange[];
  severity: AmendmentSeverity;
  withinTimeline: boolean;
  extensions?: Extension[];
}

export interface ProposalChange {
  /** the dotted path of the changed field in the sanctioning record */
  field: string;
  /** the field's value before the proposal, whatever its type at that path */
  previousValue: unknown;
  /** the value the proposal assigns at that path */
  proposedValue: unknown;
  changeType: 'MODIFIED' | 'ADDED' | 'REMOVED';
}

// ---------------------------------------------------------------------------
// Compliance
// ---------------------------------------------------------------------------

export interface ComplianceRecord {
  status: ComplianceStatus;
  items: ComplianceItem[];
  notes?: ReviewNote[];
  completedAt?: string;
}

export const ComplianceItemTypeEnum = {
  RESULTS_SUBMISSION: 'RESULTS_SUBMISSION',
  FINANCIAL_RECONCILIATION: 'FINANCIAL_RECONCILIATION',
  INCIDENT_REPORT: 'INCIDENT_REPORT',
  PRIZE_MONEY_CONFIRMATION: 'PRIZE_MONEY_CONFIRMATION',
  SANCTION_FEE_PAYMENT: 'SANCTION_FEE_PAYMENT',
  SUPERVISOR_REPORT: 'SUPERVISOR_REPORT',
  FACILITY_REPORT: 'FACILITY_REPORT',
  SAFEGUARDING_REPORT: 'SAFEGUARDING_REPORT',
  CUSTOM: 'CUSTOM',
} as const;

/** A compliance item's type: one the enum names, or a sanctioning body's own. */
export type ComplianceItemType = (typeof ComplianceItemTypeEnum)[keyof typeof ComplianceItemTypeEnum] | (string & {});

export interface ComplianceItem {
  itemId: string;
  itemType: ComplianceItemType;
  description: string;
  required: boolean;
  status: ComplianceItemStatus;
  deadline?: string;
  submittedAt?: string;
  verifiedAt?: string;
  /** what `submitComplianceItem` was given: its shape is the sanctioning body's own */
  value?: unknown;
  extensions?: Extension[];
}

// ---------------------------------------------------------------------------
// Sanctioning Policy
// ---------------------------------------------------------------------------

export interface SanctioningPolicy {
  policyName: string;
  policyVersion: string;
  effectiveDate: string;
  supersededDate?: string;
  governingBodyId: string;

  tiers: SanctioningTier[];

  calendarRules?: CalendarRules;
  personnelRules?: PersonnelRules;
  /**
   * Which roles are expected to be present, and who may attest it — D4h.
   *
   * Declares what TMX otherwise has to INFER from behaviour. `0 of 2 checked in` has two opposite
   * meanings ("nobody has arrived yet" at a desk that runs check-in; "we don't use check-in here" at
   * the majority of tournaments) and the record cannot currently tell them apart.
   *
   * Optional, and its absence is not a default: a tournament with no sanctioning policy is not
   * declaring `notUsed`, it is declaring nothing, and a client's own heuristic remains the best
   * answer available for it.
   */
  presence?: PresenceRules;
  amendmentRules?: AmendmentRules;
  postEventRequirements?: PostEventRequirement[];
  transitionGuards?: TransitionGuard[];

  requireEndorsement?: boolean;
  requiredEndorsementCount?: number; // default 1 when requireEndorsement is true
  requireInsurance?: boolean;
  requireSafetyPlan?: boolean;
  requireMedicalPlan?: boolean;
  requireAntiCorruption?: boolean;
  requireSafeguarding?: boolean;

  minimumLeadWeeks?: number;
  resultsDeadlineDays?: number;
  requirePostEventReport?: boolean;

  extensions?: Extension[];
}

export interface SanctioningTier {
  tierName: string;
  tierLevel: number;

  allowedEventTypes?: EventTypeUnion[];
  allowedCategories?: Category[];
  allowedGenders?: GenderUnion[];
  allowedDisciplines?: DisciplineUnion[];

  allowedDrawTypes?: DrawTypeUnion[];
  allowedDrawSizes?: number[];
  maxQualifyingDrawSize?: number;
  qualifyingAllowed?: boolean;

  // Draw composition constraints
  maxWildcards?: number;
  maxAlternates?: number;
  maxQualifiers?: number;

  allowedMatchUpFormats?: string[];

  /**
   * Prize-money bounds for the tier.
   *
   * `MonetaryAmount` rather than a bare number because the comparison is otherwise undefined: a
   * bound of `15000` could be $15,000 or $150.00, and could be in any currency. Stating both makes
   * the check well-formed and lets a validator refuse to compare across currencies rather than
   * producing a confident wrong answer.
   */
  minimumPrizeMoney?: MonetaryAmount;
  maximumPrizeMoney?: MonetaryAmount;
  currencyCode?: string;
  sanctionFeePercent?: number;
  sanctionFeeFixed?: number;

  minimumCourts?: number;
  requireBackdrops?: boolean;
  requireScoreboards?: boolean;

  minimumOfficials?: number;
  officialCertificationLevel?: string;
  tdRefereeSameAllowed?: boolean;

  minimumParticipants?: number;

  rankingPointsProfile?: string;

  prerequisiteTiers?: string[];
  prerequisiteEventCount?: number;

  minimumLeadWeeks?: number;

  extensions?: Extension[];
}

export interface CalendarRules {
  proximityRadiusKm?: number;
  proximityWeeks?: number;
  blackoutDates?: string[];
  mandatoryWeeks?: string[];
  maxEventsPerWeek?: number;
  calendarSections?: CalendarSection[];
}

export interface CalendarSection {
  sectionId: string;
  sectionName: string;
  countryCodes?: CountryCodeUnion[];
  regionCodes?: string[];
}

export interface CalendarEvent {
  sanctioningId?: string;
  tournamentId?: string;
  tournamentName?: string;
  startDate: string;
  endDate: string;
  sanctioningTier?: TierClassification;
  calendarSection?: string;
  countryCode?: CountryCodeUnion;
  coordinates?: Coordinates;
}

export interface CalendarContext {
  existingEvents: CalendarEvent[];
  calendarRules: CalendarRules;
}

export interface PersonnelRules {
  roles: PersonnelRole[];
}

/**
 * The role a personnel rule asks for — a CODE, resolved by exact equality, never by substring.
 *
 * `ParticipantRoleUnion` covers the participant-level roles (`DIRECTOR`, `OFFICIAL`, …) and
 * `OfficialRoleSubtype` the officiating subtypes (`REFEREE`, `DEPUTY_REFEREE`, `CHAIR_UMPIRE`, …).
 * It was a free display string, substring-matched, so a `'Deputy Referee'` rule was satisfied by the
 * tournament referee. Labels belong to consumers; the factory keeps codes.
 */
export type PersonnelRoleCode = ParticipantRoleUnion | OfficialRoleSubtype;

export interface PersonnelRole {
  roleName: PersonnelRoleCode;
  required: boolean;
  minimumCount?: number;
  certificationRequired?: string;
  safeguardingRequired?: boolean;
}

export interface AmendmentRules {
  substantialChangeFields?: string[];
  noChangeWindowWeeks?: number;
  substantialChangeWindowWeeks?: number;
  prizeMoneyIncrease?: 'ALLOWED' | 'REQUIRES_REVIEW' | 'PROHIBITED';
  prizeMoneyDecrease?: 'ALLOWED' | 'REQUIRES_REVIEW' | 'PROHIBITED';
  lateChangePenalty?: boolean;
}

export interface PostEventRequirement {
  itemType: ComplianceItemType;
  description: string;
  required: boolean;
  deadlineDays: number;
  tiers?: string[];
}

export type TransitionGuardType =
  'ENDORSEMENT_REQUIRED' | 'PROPOSAL_VALID' | 'ALL_CONDITIONS_MET' | 'COMPLIANCE_COMPLETE' | 'CUSTOM';

export interface TransitionGuard {
  from: SanctioningStatus;
  to: SanctioningStatus;
  guard: TransitionGuardType;
  customGuardField?: string; // dot-path field that must be truthy (for CUSTOM guard)
  message?: string; // error message when guard fails
  tiers?: string[]; // only apply to specific tiers
}

// ---------------------------------------------------------------------------
// Engine Types
// ---------------------------------------------------------------------------

export type SanctioningRecords = {
  [sanctioningId: string]: SanctioningRecord;
};

export type SanctioningDirective = {
  pipe?: { [key: string]: boolean };
  params?: Record<string, unknown>;
  method: string;
};

export type SanctioningDirectives = SanctioningDirective[];

/** a sanctioned transit between two facilities, `oneWay` from the first to the second */
export interface FacilityTransitProposal {
  facilityIds: [string, string];
  minutes: number;
  oneWay?: boolean;
}
