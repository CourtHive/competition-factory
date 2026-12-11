import { eventProposalRefusal, type EventProposalRefusal } from '@Mutate/sanctioning/eventProposalRefusal';
import { nowIso, now as clockNow } from '@Tools/clock';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { UUID } from '@Tools/UUID';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  MISSING_SANCTIONING_RECORD,
  AMENDMENT_NOT_FOUND,
  AMENDMENT_NOT_ALLOWED,
  CHANGE_WINDOW_CLOSED,
  AMENDABLE_STATUSES,
} from '@Constants/sanctioningConstants';

// types
import type {
  SanctioningRecord,
  SanctioningPolicy,
  Amendment,
  ProposalChange,
  AmendmentSeverity,
  AmendmentRules,
} from '@Types/sanctioningTypes';

// ---------------------------------------------------------------------------
// Propose Amendment
// ---------------------------------------------------------------------------

type ProposeAmendmentArgs = {
  sanctioningRecord: SanctioningRecord;
  changes: ProposalChange[];
  sanctioningPolicy?: SanctioningPolicy;
  proposedBy?: string;
  amendmentId?: string;
};

export function proposeAmendment({
  sanctioningRecord,
  changes,
  sanctioningPolicy,
  proposedBy,
  amendmentId,
}: ProposeAmendmentArgs) {
  if (!sanctioningRecord) return { error: MISSING_SANCTIONING_RECORD };
  if (!Array.isArray(changes) || changes.length === 0) {
    return { error: INVALID_VALUES, context: { message: 'At least one change is required' } };
  }
  const prototypeField = changes.find((change) => typeof change?.field !== 'string' || namesPrototype(change.field));
  if (prototypeField) {
    return {
      error: INVALID_VALUES,
      context: { message: 'A change field may not name a prototype', field: prototypeField?.field },
    };
  }
  if (!AMENDABLE_STATUSES.includes(sanctioningRecord.status)) {
    return { error: AMENDMENT_NOT_ALLOWED, context: { status: sanctioningRecord.status } };
  }

  const policy = sanctioningPolicy ?? sanctioningRecord.policySnapshot;
  const rules = policy?.amendmentRules;

  // Timeline gate
  const timelineCheck = checkTimeline(sanctioningRecord, rules);
  if (timelineCheck.blocked) {
    return { error: CHANGE_WINDOW_CLOSED, context: { message: timelineCheck.reason } };
  }

  // An amendment that would leave an event proposal no event writer accepts is refused before it is stored, whether
  // it would be auto-approved or wait for review: activation would refuse the record it leaves
  const eventsRefusal = amendedEventsRefusal(sanctioningRecord, changes);
  if (eventsRefusal) return eventsRefusal;

  // Classify severity
  const severity = classifySeverity(changes, rules);

  const now = nowIso();
  const amendment: Amendment = {
    // Caller-supplied id wins — see addReviewNote for why this is not cosmetic.
    amendmentId: amendmentId ?? UUID(),
    status: 'PROPOSED',
    proposedAt: now,
    proposedBy,
    // a copy: the stored amendment does not hold the caller's changes
    changes: makeDeepCopy(changes, false, true),
    severity,
    withinTimeline: timelineCheck.withinSubstantialWindow !== false,
  };

  // Auto-approve minor amendments within timeline if no reviewer needed
  if (severity === 'MINOR' && timelineCheck.withinSubstantialWindow !== false) {
    amendment.status = 'APPROVED';
    amendment.resolvedAt = now;
    applyChanges(sanctioningRecord, changes);
  }

  sanctioningRecord.amendments ??= [];
  sanctioningRecord.amendments.push(amendment);
  sanctioningRecord.updatedAt = now;
  sanctioningRecord.version += 1;

  return {
    ...SUCCESS,
    amendmentId: amendment.amendmentId,
    severity,
    autoApproved: amendment.status === 'APPROVED',
  };
}

// ---------------------------------------------------------------------------
// Review Amendment
// ---------------------------------------------------------------------------

type ReviewAmendmentArgs = {
  sanctioningRecord: SanctioningRecord;
  amendmentId: string;
  approved: boolean;
  reviewerNotes?: string;
};

export function reviewAmendment({ sanctioningRecord, amendmentId, approved, reviewerNotes }: ReviewAmendmentArgs) {
  if (!sanctioningRecord) return { error: MISSING_SANCTIONING_RECORD };
  if (!amendmentId) return { error: INVALID_VALUES, context: { message: 'Missing amendmentId' } };

  const amendment = sanctioningRecord.amendments?.find((a) => a.amendmentId === amendmentId);
  if (!amendment) return { error: AMENDMENT_NOT_FOUND, context: { amendmentId } };

  if (amendment.status !== 'PROPOSED') {
    return { error: INVALID_VALUES, context: { message: `Amendment is ${amendment.status}, not PROPOSED` } };
  }

  // Judged again at approval, on the record as it stands now (it may have changed since the proposal, or the amendment
  // may have been stored before 8.0.0): a refused approval writes nothing and leaves the amendment PROPOSED
  if (approved) {
    const eventsRefusal = amendedEventsRefusal(sanctioningRecord, amendment.changes);
    if (eventsRefusal) return eventsRefusal;
  }

  const now = nowIso();
  amendment.resolvedAt = now;
  if (reviewerNotes) amendment.reviewerNotes = reviewerNotes;

  if (approved) {
    amendment.status = 'APPROVED';
    applyChanges(sanctioningRecord, amendment.changes);
  } else {
    amendment.status = 'REJECTED';
  }

  sanctioningRecord.updatedAt = now;
  sanctioningRecord.version += 1;

  return { ...SUCCESS, approved };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function classifySeverity(changes: ProposalChange[], rules?: AmendmentRules): AmendmentSeverity {
  if (!rules?.substantialChangeFields?.length) return 'MINOR';

  const isSubstantial = changes.some((change) => {
    // Normalize bracket notation: "events[0].drawSize" → "events.0.drawSize"
    const normalizedField = change.field.replaceAll(/\[(\d+)\]/g, '.$1');
    return rules.substantialChangeFields!.some((pattern) => {
      // Support wildcard patterns like "events.*.drawSize"
      const regex = new RegExp('^' + pattern.replaceAll('.*.', String.raw`\.[^.]+\.`).replaceAll('*', '[^.]+') + '$');
      return regex.test(normalizedField);
    });
  });

  return isSubstantial ? 'SUBSTANTIAL' : 'MINOR';
}

function checkTimeline(
  record: SanctioningRecord,
  rules?: AmendmentRules,
): { blocked: boolean; reason?: string; withinSubstantialWindow?: boolean } {
  if (!rules) return { blocked: false };

  const startDate = new Date(record.proposal.proposedStartDate);
  const now = clockNow();
  const weeksUntil = (startDate.getTime() - now.getTime()) / (7 * 24 * 60 * 60 * 1000);

  if (rules.noChangeWindowWeeks && weeksUntil < rules.noChangeWindowWeeks) {
    return {
      blocked: true,
      reason: `No changes permitted within ${rules.noChangeWindowWeeks} weeks of event (${Math.floor(weeksUntil)} weeks remaining)`,
    };
  }

  const withinSubstantialWindow =
    rules.substantialChangeWindowWeeks === undefined ? undefined : weeksUntil >= rules.substantialChangeWindowWeeks;

  return { blocked: false, withinSubstantialWindow };
}

// Fields amendments are allowed to modify. All other paths are rejected to prevent tampering with
// internal state. Every entry here addresses the proposal EXCEPT the ones in RECORD_LEVEL_FIELDS
// below, which live on the sanctioning record itself.
const AMENDABLE_FIELD_PREFIXES = new Set([
  'tournamentName',
  'formalName',
  'promotionalName',
  'proposedStartDate',
  'proposedEndDate',
  'hostCountryCode',
  'surfaceCategory',
  'indoorOutdoor',
  'localTimeZone',
  'sanctioningTier',
  'totalPrizeMoney',
  'entryFees',
  'calendarSection',
  'events',
  'venues',
  'officials',
  'tournamentDirector',
  'referee',
  'registrationProfile',
]);

/**
 * Amendable fields that live on the sanctioning RECORD, not on its proposal.
 *
 * `sanctioningTier` is the only one today. It was previously routed at `proposal.sanctioningTier` —
 * a field that was declared but never assigned by any path, so every amendment to it wrote a
 * property nothing read. The tier's single home is the record; the amendment has to follow it.
 */
const RECORD_LEVEL_FIELDS = new Set(['sanctioningTier']);

function fieldRoot(field: string): string {
  return field.replaceAll(/\[\d+\]/g, '.*').split('.')[0];
}

// A path segment that resolves to a prototype rather than a value: writing through it pollutes every object in the
// process (CodeQL #218: `events.__proto__.x` wrote Array.prototype.x on approval).
// A segment is `__proto__`, `constructor` or `prototype`, alone or with one `[index]`, between dots or the field's ends.
// One test of the whole field, rather than a split and a replace per segment.
const PROTOTYPE_SEGMENT = /(?:^|\.)(?:__proto__|constructor|prototype)(?:\[\d+\])?(?:\.|$)/;

function namesPrototype(field: string): boolean {
  return PROTOTYPE_SEGMENT.test(field);
}

function isAmendableField(field: string): boolean {
  return AMENDABLE_FIELD_PREFIXES.has(fieldRoot(field)) && !namesPrototype(field);
}

/** `name[index]` notation in an amendment path, e.g. `events[0].drawSize`. */
const ARRAY_KEY = /^(\w+)\[(\d+)\]$/;

/**
 * Amendments address the record's own stored data, including optional fields added at the leaf. An own-key check
 * rather than a descriptor read: the record is data, so an own key holds a value, and nothing is inherited.
 */
function ownValue(target: unknown, key: string | number) {
  if (target === null || typeof target !== 'object') return undefined;
  return Object.hasOwn(target, key) ? (target as Record<string | number, unknown>)[key] : undefined;
}

/** Resolve one path segment against the record. */
function descend(target: unknown, key: string) {
  const arrayMatch = ARRAY_KEY.exec(key);
  if (!arrayMatch) return ownValue(target, key);

  const arr = ownValue(target, arrayMatch[1]);
  return Array.isArray(arr) ? ownValue(arr, Number(arrayMatch[2])) : undefined;
}

/** Walk every segment but the last, so the caller ends up holding the object to write into. */
function resolveContainer(root: any, parts: string[]): any {
  let target = root;
  for (const key of parts.slice(0, -1)) {
    target = descend(target, key);
    if (target === undefined || target === null) return undefined;
  }
  return target;
}

/** Write at the final segment. Out-of-bounds array writes are dropped rather than extending the array. */
function assignAt(container: any, lastKey: string, value: any) {
  if (typeof container !== 'object' || container === null) return;
  const arrayMatch = ARRAY_KEY.exec(lastKey);
  if (arrayMatch) {
    const arr = ownValue(container, arrayMatch[1]);
    const index = Number(arrayMatch[2]);
    if (Array.isArray(arr) && index < arr.length) arr[index] = value;
    return;
  }

  // Define a data property on this record, preserving the attributes of existing fields.
  Object.defineProperty(
    container,
    lastKey,
    Object.hasOwn(container, lastKey) ? { value } : { value, enumerable: true, writable: true, configurable: true },
  );
}

/**
 * The refusal for amendment changes that would leave the proposal's events in a shape no event writer accepts, or
 * undefined. `events` is amendable, so a change can set an eventType, category, tieFormat or eventOtherIds that
 * addEventProposal and updateEventProposal refuse, or replace the list itself. Judged on a copy with the changes
 * applied exactly as an approval applies them; only an amendment that changes `events` is judged.
 */
function amendedEventsRefusal(record: SanctioningRecord, changes: ProposalChange[]): EventProposalRefusal | undefined {
  if (!changes.some((change) => change.changeType !== 'REMOVED' && fieldRoot(change.field) === 'events'))
    return undefined;
  const amended = structuredClone(record);
  applyChanges(amended, changes);
  const events: unknown = amended.proposal?.events;
  if (!Array.isArray(events))
    return { error: INVALID_VALUES, context: { message: 'An amendment must leave the proposal a list of events' } };
  for (const eventProposal of events) {
    const refusal = eventProposalRefusal(eventProposal);
    if (refusal) return refusal;
  }
  return undefined;
}

function applyChanges(record: SanctioningRecord, changes: ProposalChange[]) {
  for (const change of changes) {
    if (change.changeType === 'REMOVED') continue;
    if (!isAmendableField(change.field)) continue;

    const parts = change.field.split('.');
    const root = RECORD_LEVEL_FIELDS.has(fieldRoot(change.field)) ? record : record.proposal;
    const container = resolveContainer(root, parts);
    const lastKey = parts.at(-1);

    if (container !== undefined && container !== null && lastKey) {
      // a copy: the record does not share the value with the amendment, nor with the caller who proposed it
      assignAt(container, lastKey, makeDeepCopy(change.proposedValue, false, true));
    }
  }
}
