---
title: Sanctioning Governor
---

:::warning Governor API transition at 8.0.0

See the [8.0.0 transition index](/docs/implementation/engine-api-transition-8) for each route’s status and replacement. The individual references cover [`querySanctioningRecord`](/docs/implementation/records/querySanctioningRecord), [`validateStatusTransition`](/docs/implementation/validation/validateStatusTransition).

:::

```ts
import { sanctioningGovernor } from 'competition-factory';
```

:::info Standalone tools

Use `tools.sanctioning.querySanctioningRecord` and `tools.sanctioning.validateStatusTransition` with their original parameters. Factory 8.0 retires the governor aliases. See [tools by domain](/docs/tools/tools-overview#domains-stateless-functions-by-subject).

:::

The **sanctioningGovernor** re-exports all sanctioning mutation and query functions for use outside the sanctioning engine. While the `sanctioningEngine` provides a complete stateful API, the governor exports individual functions that can be called directly with a `sanctioningRecord` parameter.

For full engine documentation including state management, executionQueue, and workflow examples, see [Sanctioning Engine](../engines/sanctioning-engine.md).

---

## Mutations

### createSanctioningRecord

Creates a new `SanctioningRecord` in `DRAFT` status.

```ts
{
  governingBodyId: string;
  applicant: Applicant;
  proposal: TournamentProposal;
  sanctioningTier?: TierClassification;
  sanctioningPolicy?: string;
}
```

**Returns:** `{ success, sanctioningRecord }`

---

### updateProposal

Updates proposal fields on a record in editable status (`DRAFT` or `MODIFICATION_REQUESTED`).

```ts
{
  sanctioningRecord: SanctioningRecord;
  updates: Partial<TournamentProposal>;
}
```

---

### addEventProposal / removeEventProposal / updateEventProposal

CRUD operations for event proposals within a sanctioning record.

```ts
// Add
{
  sanctioningRecord;
  eventProposal: EventProposal;
}
// Returns: { success, eventProposalId }

// Remove
{
  sanctioningRecord;
  eventProposalId: string;
}

// Update
{
  sanctioningRecord;
  eventProposalId: string;
  updates: Partial<EventProposal>;
}
```

---

### submitApplication

Transitions `DRAFT` → `SUBMITTED`. Validates endorsement if required by policy. Snapshots the policy version.

```ts
{ sanctioningRecord; sanctioningPolicy?: SanctioningPolicy; priorSanctioningRecords?: SanctioningRecord[]; submittedBy?: string }
```

When `priorSanctioningRecords` are supplied, submission is refused with `OUTSTANDING_COMPLIANCE` if any of them has
compliance status `ISSUES_FLAGGED` or a required compliance item that is `OVERDUE`.

---

### reviewApplication

Transitions `SUBMITTED` → `UNDER_REVIEW`.

```ts
{ sanctioningRecord; reviewer?: Reviewer }
```

---

### approveApplication

Transitions `UNDER_REVIEW` or `CONDITIONALLY_APPROVED` → `APPROVED`.

```ts
{ sanctioningRecord; approvedBy?: string; reason?: string }
```

---

### conditionallyApprove

Transitions `UNDER_REVIEW` → `CONDITIONALLY_APPROVED` with conditions.

```ts
{ sanctioningRecord; conditions: Array<{ description: string }>; approvedBy?: string }
```

---

### meetCondition

Marks a condition as met. Returns `{ allConditionsMet: boolean }`.

```ts
{ sanctioningRecord; conditionId: string; metNotes?: string }
```

---

### rejectApplication

Transitions to `REJECTED` (terminal).

```ts
{ sanctioningRecord; rejectedBy?: string; reason?: string }
```

---

### withdrawApplication

Transitions to `WITHDRAWN` (terminal). Available from `DRAFT`, `SUBMITTED`, `CONDITIONALLY_APPROVED`, `APPROVED`, `MODIFICATION_REQUESTED`.

```ts
{ sanctioningRecord; withdrawnBy?: string; reason?: string }
```

---

### requestModification

Transitions to `MODIFICATION_REQUESTED`, making the proposal editable again.

```ts
{ sanctioningRecord; requestedBy?: string; note?: string }
```

---

### requestEndorsement / endorseApplication / declineEndorsement

Endorsement sub-workflow.

```ts
// Request
requestEndorsement(params: { sanctioningRecord; endorserId: string; endorserName?: string; endorserContact?: PersonReference;
  endorsementLevel?: number; prerequisiteEndorserId?: string })

// Endorse — endorserId selects which endorsement; omitted, the first endorsement is used
endorseApplication(params: { sanctioningRecord; endorserId?: string; endorserNotes?: string; conditions?: string[] })

// Decline — endorserId as for endorseApplication
declineEndorsement(params: { sanctioningRecord; endorserId?: string; declineReason?: string })
```

---

### addReviewNote

Adds a review note to the record.

```ts
{ sanctioningRecord; note: string; reviewerId?: string; reviewerName?: string }
```

**Returns:** `{ success, noteId }`

---

### openProposalRegistration

Opens (or adjusts) public registration on a proposal **before** a `tournamentRecord` exists. Assigns a `tournamentId` to the proposal (minting one if absent) so a public site can render a registration page against a not-yet-activated proposal, and gives each proposed event a stable `eventId`. Merges any supplied `registrationProfile` fields and ensures `entriesOpen` is set (opening now when no explicit value is present). Gated only against terminal statuses (`REJECTED`, `WITHDRAWN`, `CLOSED`); stricter workflow/policy is enforced by the consuming service.

```ts
{ sanctioningRecord; tournamentId?: string; registrationProfile?: Partial<RegistrationProfile> }
```

**Returns:** `{ success, tournamentId, registrationProfile }`

---

### activateFromSanctioning

Generates a `tournamentRecord` from an `APPROVED` sanctioning record and transitions to `ACTIVE`. Reuses the `tournamentId` and per-event `eventId`s already assigned by [`openProposalRegistration`](#openproposalregistration) — so registrations collected before activation remain valid — otherwise mints new ids.

```ts
{ sanctioningRecord; sanctioningPolicy?: SanctioningPolicy; venues?: Venue[]; uuids?: string[] }
```

`uuids` is an optional pool of ids for the generated compliance-checklist items, consumed in order; supply it when
item identity must survive a replay. A pool shorter than the number of applicable post-event requirements returns
`INSUFFICIENT_UUIDS` before anything is minted.

**Venues.** Pass `venues` to materialize canonical venues onto the generated `tournamentRecord` —
typically pulled by the caller from a facility registry for the facility the sanctioning record was
attached to. They are **supplied, not resolved**: the factory has no runtime dependencies and no
service awareness, so resolution belongs to the caller and materialization to the engine. A canonical
venue carries `facilityId` and typed `courts`, so the activated tournament inherits one
cross-tournament identity for the place it is played at instead of a re-entered venue.

When no `venues` are supplied, `proposal.venues` (`VenueProposal[]`) is materialized instead. That is
a fallback: a proposal venue is what an applicant typed, so it has no canonical identity — its
`facilityId` defaults to its own `venueId` — and `numberOfCourts` is deliberately **not** expanded
into placeholder courts, which would fabricate identities to be reconciled against a registry later.
Supplied `venues` always win over the proposal description.

**Draw sizes.** Each event proposal's `drawSize` becomes the activated event's
`entryProfile.targetDrawSize`, and its `qualifyingDrawSize` becomes `entryProfile.qualifyingDrawSize`
(positive whole numbers only). A proposal does not state how many qualifiers enter the main draw, so
`entryProfile.qualifiersCount` is left for the director to set with [`modifyEvent`](/docs/governors/event-governor#modifyevent).
[`getEventEntrySpace`](/docs/governors/entries-governor#getevententryspace) counts acceptance places from them
until a draw is generated.

**Returns:** `{ success, tournamentRecord, unresolvedTransits? }` — `unresolvedTransits` lists any proposed facility
transits that could not be resolved onto the activated venues.

---

### proposeAmendment

Proposes changes to an `APPROVED` or `ACTIVE` record. Minor amendments are auto-approved; substantial amendments require review.

An amendment that changes `events` is judged on the events it would leave, by the checks `addEventProposal` applies: an `eventType` outside `SINGLES`, `DOUBLES`, `TEAM` and `HYBRID` is refused with `INVALID_EVENT_TYPE`, a tieFormat on a proposal that is not `TEAM` with `INVALID_TIE_FORMAT`, and a category type, `eventOtherIds` list or `events` value no event can take with `INVALID_VALUES`. A refused amendment is not stored, whether it would be auto-approved or wait for review.

```ts
{ sanctioningRecord; changes: ProposalChange[]; sanctioningPolicy?: SanctioningPolicy; proposedBy?: string }
```

**Returns:** `{ success, amendmentId, severity, autoApproved }`

---

### reviewAmendment

Approves or rejects a proposed amendment. Approved amendments apply their changes to the proposal.

Approval judges the amendment's events again, on the record as it stands, by the checks `proposeAmendment` applies. A refused approval writes nothing and leaves the amendment `PROPOSED`; rejecting it is still open.

```ts
{ sanctioningRecord; amendmentId: string; approved: boolean; reviewerNotes?: string }
```

---

### transitionToPostEvent

Transitions `ACTIVE` → `POST_EVENT`.

```ts
{ sanctioningRecord; transitionedBy?: string }
```

---

### submitComplianceItem / verifyComplianceItem / waiveComplianceItem

Compliance item lifecycle management.

```ts
// Submit
submitComplianceItem(params: { sanctioningRecord; itemId: string; value?: any })

// Verify
verifyComplianceItem(params: { sanctioningRecord; itemId: string }): { success: boolean; allCompliant: boolean }

// Waive
waiveComplianceItem(params: { sanctioningRecord; itemId: string; reason?: string })
```

---

### flagComplianceIssues

Transitions `POST_EVENT` → `ISSUES_FLAGGED`.

```ts
{ sanctioningRecord; transitionedBy?: string; reason?: string }
```

---

### checkComplianceDeadlines

Marks `PENDING` compliance items whose `deadline` has passed as `OVERDUE` and recomputes the compliance status.

```ts
{ sanctioningRecord; asOfDate?: string } // asOfDate defaults to now
```

**Returns:** `{ success, overdueCount }` — `COMPLIANCE_NOT_APPLICABLE` when the record has no compliance.

---

### closeApplication

Transitions to `CLOSED` (terminal).

```ts
{ sanctioningRecord; closedBy?: string; reason?: string }
```

---

## Queries

### querySanctioningRecord

**Removed in 8.0.0.** Call `tools.sanctioning.querySanctioningRecord` with the same arguments. See the [`querySanctioningRecord` reference](/docs/implementation/records/querySanctioningRecord).

### getAvailableTransitions

Returns valid status transitions for the record's current status.

```ts
{
  sanctioningRecord;
}
```

**Returns:** `{ success, availableTransitions: SanctioningStatus[] }`

---

### getStatusHistory

Returns the full status transition history.

```ts
{
  sanctioningRecord;
}
```

**Returns:** `{ success, statusHistory: StatusTransition[] }`

---

### getCompleteness

Returns a completeness score (0-100%) with missing fields.

```ts
{ sanctioningRecord; sanctioningPolicy?: SanctioningPolicy }
```

**Returns:** `{ success, completeness: { score, totalFields, completedFields, missingFields } }`

---

### getEligibleTiers

Returns which policy tiers the proposal qualifies for.

```ts
{
  proposal: TournamentProposal;
  sanctioningPolicy: SanctioningPolicy;
}
```

**Returns:** `{ success, eligibleTiers, tierEligibilities }`

---

### getCalendarConflicts

Detects scheduling conflicts using injected calendar context.

```ts
{
  sanctioningRecord;
  calendarContext: CalendarContext;
}
```

**Returns:** `{ success, conflicts, errors, warnings, hasConflicts }`

Conflict types: `PROXIMITY`, `SAME_WEEK`, `BLACKOUT`, `MAX_EVENTS_PER_WEEK`

---

### validateProposal

Validates proposal against policy and optional tier constraints.

```ts
{ proposal: TournamentProposal; sanctioningPolicy: SanctioningPolicy; sanctioningTier?: TierClassification }
```

**Returns:** `{ success, valid, issues, errors, warnings }`

Checks: insurance, safety plan, medical plan, anti-corruption, safeguarding, lead time, prize money, courts, event types, draw types, draw sizes, match formats, genders, qualifying, personnel.

---

### validateStatusTransition

**Removed in 8.0.0.** Call `tools.sanctioning.validateStatusTransition` with the same arguments. See the [`validateStatusTransition` reference](/docs/implementation/validation/validateStatusTransition).
