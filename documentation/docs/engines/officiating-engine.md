---
title: Officiating Engine
---

```ts
import { officiatingEngine } from 'competition-factory';
```

The **officiatingEngine** is a standalone state engine that manages the lifecycle of official records — certifications, evaluations, assignments, and suspensions for tournament officials (chair umpires, referees, line umpires, etc.). It operates on `OfficialRecord` documents independently from tournament records.

The engine follows the same patterns as other factory engines (state management, executionQueue with piping and rollback) but manages its own state.

---

## Core Concepts

An `OfficialRecord` is the aggregate root for a single official. It contains:

- **Certifications** — credentials with status tracking (e.g., ITF Gold Badge Chair Umpire)
- **Evaluations** — performance reviews with scored criteria and workflow status
- **Assignments** — tournament role assignments with status lifecycle
- **Suspensions** — periods during which an official is ineligible
- **Certification Requirements** — org-defined prerequisites for certification levels
- **Evaluation Policies** — structured templates defining evaluation criteria and scoring

---

## State Machines

### Certification Status

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> EXPIRED
    ACTIVE --> SUSPENDED
    ACTIVE --> REVOKED
    ACTIVE --> PENDING_RENEWAL
    EXPIRED --> ACTIVE
    EXPIRED --> PENDING_RENEWAL
    SUSPENDED --> ACTIVE
    SUSPENDED --> REVOKED
    PENDING_RENEWAL --> ACTIVE
    PENDING_RENEWAL --> EXPIRED
    REVOKED --> [*]
```

**Terminal state:** `REVOKED`

### Evaluation Status

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SUBMITTED
    SUBMITTED --> REVIEWED
    SUBMITTED --> REJECTED
    REVIEWED --> APPROVED
    REVIEWED --> REJECTED
    REJECTED --> DRAFT
    APPROVED --> [*]
```

**Terminal state:** `APPROVED`

### Assignment Status

```mermaid
stateDiagram-v2
    [*] --> PROPOSED
    PROPOSED --> CONFIRMED
    PROPOSED --> DECLINED
    PROPOSED --> CANCELLED
    CONFIRMED --> CANCELLED
    CONFIRMED --> COMPLETED
    DECLINED --> [*]
    CANCELLED --> [*]
    COMPLETED --> [*]
```

**Terminal states:** `DECLINED`, `CANCELLED`, `COMPLETED`

---

## State Management

### reset

Clears all official records from engine state.

```ts
officiatingEngine.reset();
```

### getState / setState

```ts
// Get all records (deep copy)
const { officialRecords } = officiatingEngine.getState();

// Load records into engine
officiatingEngine.setState(officialRecords);
```

### setActiveOfficialRecordId / getActiveOfficialRecordId

When multiple records are loaded, set the active record for method calls that don't specify an `officialRecordId`.

```ts
officiatingEngine.setActiveOfficialRecordId('rec-001');
const activeId = officiatingEngine.getActiveOfficialRecordId();
```

### setOfficialRecord / removeOfficialRecord

```ts
const { officialRecord } = officiatingEngine.createOfficialRecord({
  personId: 'person-001',
  officialRecordId: 'rec-001',
});

// Upsert a single record
officiatingEngine.setOfficialRecord(officialRecord);

// Remove by ID
officiatingEngine.removeOfficialRecord('rec-001');
```

---

## Mutations

All mutations accept either `officialRecordId` (resolved from engine state) or `officialRecord` (passed directly).

### createOfficialRecord

Creates a new `OfficialRecord`, sets it in state, and makes it the active record.

```ts
const { officialRecord } = officiatingEngine.createOfficialRecord({
  personId: 'person-001', // required
  organisationId: 'ITF', // optional
  officialRecordId: 'rec-001', // optional — auto-generated if absent
});
```

---

### Certifications

#### addCertification

```ts
const { certification } = officiatingEngine.addCertification({
  organisationId: 'ITF', // required
  certificationFamily: 'UMPIRE', // required
  certificationLevel: 'GOLD_BADGE', // optional
  status: 'ACTIVE', // optional — defaults to ACTIVE
  validFrom: '2025-01-01', // optional
  validUntil: '2028-12-31', // optional
  documentReferences: [], // optional
  notes: '', // optional
});
```

#### modifyCertification

```ts
officiatingEngine.modifyCertification({
  certificationId: 'cert-001',
  updates: { validUntil: '2029-12-31', notes: 'Renewed' },
});
```

#### removeCertification

```ts
officiatingEngine.removeCertification({ certificationId: 'cert-001' });
```

#### transitionCertificationStatus

Validates the transition against `VALID_CERTIFICATION_TRANSITIONS` before applying. Records a `statusHistory` entry with timestamp.

```ts
officiatingEngine.transitionCertificationStatus({
  certificationId: 'cert-001',
  toStatus: 'SUSPENDED',
  transitionedBy: 'admin-001', // optional
  reason: 'Pending investigation', // optional
});
```

---

### Evaluations

#### addEvaluation

```ts
const { evaluation } = officiatingEngine.addEvaluation({
  evaluatorPersonId: 'person-002', // required — who is evaluating
  overallRating: 4.2, // required
  subjectPersonId: 'person-001', // optional
  tournamentId: 'tourn-001', // optional
  matchUpId: 'matchup-001', // optional
  evaluationDate: '2026-03-15', // optional — defaults to now
  policyName: 'ITF_CHAIR_UMPIRE_EVALUATION', // optional — links to evaluation policy
  scores: [
    // optional — criterion-level scores
    { criterionId: 'rules_knowledge', sectionId: 'pre_match', value: 4 },
  ],
  comments: 'Strong match management', // optional
});
```

#### modifyEvaluation

Only editable in `DRAFT` or `REJECTED` status.

```ts
officiatingEngine.modifyEvaluation({
  evaluationId: 'eval-001',
  updates: { overallRating: 4.5, comments: 'Updated assessment' },
});
```

#### removeEvaluation

```ts
officiatingEngine.removeEvaluation({ evaluationId: 'eval-001' });
```

#### transitionEvaluationStatus

When transitioning to `SUBMITTED`, validates that all required criteria scores are present (if an evaluation policy is attached).

```ts
officiatingEngine.transitionEvaluationStatus({
  evaluationId: 'eval-001',
  toStatus: 'SUBMITTED',
  transitionedBy: 'eval-002', // optional
  reason: '', // optional
});
```

---

### Assignments

#### assignOfficial

```ts
const { assignment } = officiatingEngine.assignOfficial({
  tournamentId: 'tourn-001', // required
  roleSubtype: 'CHAIR_UMPIRE', // required
  assignedDate: '2026-03-10', // optional
  startDate: '2026-04-01', // optional
  endDate: '2026-04-07', // optional
  assignedBy: 'admin-001', // optional
  notes: '', // optional
});
```

#### removeOfficialAssignment

```ts
officiatingEngine.removeOfficialAssignment({ assignmentId: 'assign-001' });
```

#### transitionAssignmentStatus

```ts
officiatingEngine.transitionAssignmentStatus({
  assignmentId: 'assign-001',
  toStatus: 'CONFIRMED',
  transitionedBy: 'admin-001', // optional
  reason: '', // optional
});
```

---

### Suspensions

#### addSuspension

```ts
const { suspension } = officiatingEngine.addSuspension({
  organisationId: 'ITF', // optional
  suspensionType: 'MISCONDUCT', // optional
  suspensionNotes: 'Under review', // optional
  suspendedFrom: '2026-03-01', // optional
  suspendedUntil: '2026-06-01', // optional
});
```

#### removeSuspension

```ts
officiatingEngine.removeSuspension({ suspensionId: 'susp-001' });
```

---

### Certification Requirements

#### addCertificationRequirement

Defines organisational prerequisites for a certification level. Used by `getOfficialEligibility` to check readiness.

```ts
officiatingEngine.addCertificationRequirement({
  certificationFamily: 'UMPIRE',
  certificationLevel: 'GOLD_BADGE',
  organisationId: 'ITF',
  description: 'Requirements for ITF Gold Badge',
  requirements: ['Complete advanced course', 'Pass written exam'],
  prerequisiteLevels: ['SILVER_BADGE'], // optional
  minimumAssignments: 50, // optional
  minimumEvaluationScore: 4.0, // optional
  validityPeriodMonths: 48, // optional
});
```

---

### Conflict of Interest

Declared relationships that make an official unsuitable for an assignment. Self-declaration is how
federations administer this — the factory cannot infer that an official coaches a player.

#### addConflictDeclaration / removeConflictDeclaration

```ts
const officialRecordId = officiatingEngine.createOfficialRecord({ personId: 'person-001' }).officialRecord
  .officialRecordId;

// At least one of personId / participantId / organisationId is REQUIRED — a declaration that
// identifies nobody can never match a participant.
const { declarationId } = officiatingEngine.addConflictDeclaration({
  officialRecordId,
  personId: 'person-042',
  relationship: 'COACH',
});
// → { success: true, declaration, declarationId }

officiatingEngine.removeConflictDeclaration({ officialRecordId, declarationId });
```

#### getOfficialConflicts

Evaluates the official against a supplied participant list.

```ts
const officialRecordId = officiatingEngine.createOfficialRecord({ personId: 'person-001' }).officialRecord
  .officialRecordId;
const policyDefinitions = fixtures.policies.POLICY_OFFICIATING_CONFLICT_OF_INTEREST;

officiatingEngine.getOfficialConflicts({
  officialRecordId,
  participants, // the participants to check against
  nationalityCode: 'FRA', // optional — required for the NATIONALITY rule
  policyDefinitions, // POLICY_OFFICIATING_CONFLICT_OF_INTEREST or a variant
});
// → { success: true, conflicts, blocked }
```

Rules absent from the policy, or present with `enabled: false`, are not evaluated at all — a policy is
an allow-list of checks, never a silent partial application.

:::note `getMatchUpOfficialConflicts` lives on `tournamentEngine`, not here
The per-matchUp variant needs a `tournamentRecord` + `drawDefinition`, which officiating-engine state
does not hold — this engine is an `OfficialRecord` aggregate. It is exposed on **`tournamentEngine`**,
which resolves both from its own state:

```ts
const { officialRecord } = officiatingEngine.createOfficialRecord({ personId: 'person-001' });

tournamentEngine.getMatchUpOfficialConflicts({
  drawId, // tournamentRecord + drawDefinition resolved from engine state
  matchUpId,
  officialRecord, // optional registry record
  policyDefinitions: fixtures.policies.POLICY_OFFICIATING_CONFLICT_OF_INTEREST,
});
// → { success, conflicts, blocked, checkedParticipants }
```

Regression tests assert both halves: that it is absent here, and that it is present and state-resolving
on `tournamentEngine`.
:::

### Evaluation Policies

#### addEvaluationPolicy

Attaches a structured evaluation template to the official record. Two evaluation policies are published by the catalogue package (`@courthive/competition-catalogue`): `TEMPLATE_OFFICIATING_EVALUATION_CHAIR_UMPIRE` and `TEMPLATE_OFFICIATING_EVALUATION_REFEREE`.

```ts
import { TEMPLATE_OFFICIATING_EVALUATION_CHAIR_UMPIRE } from '@courthive/competition-catalogue';
import { fixtures } from 'competition-factory';

officiatingEngine.addEvaluationPolicy({
  evaluationPolicy: TEMPLATE_OFFICIATING_EVALUATION_CHAIR_UMPIRE,
});
```

Policy structure:

```ts
{
  policyName: string;
  policyVersion: string;
  organisationId: string;
  officialRoleSubtype: string;
  scoringMethod: 'WEIGHTED_AVERAGE' | 'SIMPLE_AVERAGE' | 'SUM';
  passingThreshold: number;
  sections: [{
    sectionId: string;
    sectionName: string;
    weight: number;
    criteria: [{
      criterionId: string;
      criterionName: string;
      description: string;
      scoringType: 'SCALE' | 'NUMERIC' | 'CHECKLIST' | 'TEXT';
      scaleOptions?: [{ value: number; label: string }];
      required: boolean;
      weight: number;
    }]
  }]
}
```

---

## Queries

### getOfficialRecord

Returns the full `OfficialRecord` structure.

```ts
const { officialRecord } = officiatingEngine.getOfficialRecord();
// or with explicit ID
const { officialRecord: byId } = officiatingEngine.getOfficialRecord({ officialRecordId: 'rec-001' });
```

---

### getOfficialCertifications

Returns certifications with optional filtering.

```ts
const { certifications } = officiatingEngine.getOfficialCertifications({
  certificationFamily: 'UMPIRE', // optional
  certificationLevel: 'GOLD_BADGE', // optional
  organisationId: 'ITF', // optional
  activeOnly: true, // optional — filters to ACTIVE status
});
```

---

### validateCertification

Checks whether a specific certification is currently valid (status, date range).

```ts
const { valid, reasons, certification } = officiatingEngine.validateCertification({
  certificationId: 'cert-001',
  asOfDate: '2026-06-15', // optional — defaults to today
});
// valid: boolean
// reasons: string[] — empty when valid, populated with failure reasons otherwise
```

---

### getEvaluations

Returns all evaluations, optionally filtered.

```ts
const { evaluations } = officiatingEngine.getEvaluations();
```

---

### getEvaluationSummary

Computes aggregate statistics from `APPROVED` evaluations.

```ts
const { summary } = officiatingEngine.getEvaluationSummary({
  policyName: 'ITF_CHAIR_UMPIRE_EVALUATION', // optional — filter by policy
});
// summary: { evaluationCount: number, averageRating: number, latestRating?: number, latestDate?: string }
```

---

### getEvaluationTemplate

Converts an evaluation policy into a flat array of form fields for UI rendering.

```ts
const { fields, evaluationPolicy } = officiatingEngine.getEvaluationTemplate({
  policyName: 'ITF_CHAIR_UMPIRE_EVALUATION', // resolves from record's policies
});
// fields: EvaluationFormField[] — flat list with sectionId, criterionId, scoringType, etc.
```

Can also accept `evaluationPolicy` directly (without an official record).

---

### getOfficialEligibility

Checks whether an official meets all requirements for a given certification, as of `asOfDate` (default: today). The
requirement evidence is read as of that date too: an assignment counts as completed, and an evaluation as approved,
only if its status history shows it so by then. Work completed or approved later does not qualify the official for an
earlier date.

```ts
const { eligible, reasons } = officiatingEngine.getOfficialEligibility({
  certificationFamily: 'UMPIRE',
  certificationLevel: 'GOLD_BADGE', // optional
  organisationId: 'ITF', // optional
  asOfDate: '2026-06-15', // optional
});
// eligible: boolean
// reasons: string[] — e.g., ['Official has active suspension(s)', 'Insufficient completed assignments: 12/50']
```

---

### getOfficialAssignments

Returns assignments with optional filtering.

```ts
const { assignments } = officiatingEngine.getOfficialAssignments({
  tournamentId: 'tourn-001', // optional
  roleSubtype: 'CHAIR_UMPIRE', // optional
  status: 'CONFIRMED', // optional
});
```

---

## Execution Queue

Batch-execute multiple directives with optional rollback on error and result piping between steps.

```ts
const result = officiatingEngine.executionQueue(
  [
    {
      method: 'createOfficialRecord',
      params: { personId: 'person-001', organisationId: 'ITF' },
    },
    {
      method: 'addCertification',
      params: { organisationId: 'ITF', certificationFamily: 'UMPIRE' },
      pipe: { officialRecordId: true }, // pipes officialRecordId from the createOfficialRecord result
    },
    {
      method: 'transitionCertificationStatus',
      params: { toStatus: 'SUSPENDED', reason: 'Pending review' },
      pipe: { certificationId: true }, // pipes certificationId from the addCertification result
    },
  ],
  true,
); // rollbackOnError = true

// result: { success, results: [{ success, methodName, ... }, ...] }
// On error: { error, rolledBack: true }
```

**Piping**: The `pipe` object maps keys from the previous result into the current directive's params. This enables chaining operations where a later step needs an ID produced by an earlier one. Only the immediately previous result is read, and only its top-level keys: a key it does not have leaves the directive's own param in place, and a key it has replaces it. Methods that create something return its id at the top level for this purpose: `createOfficialRecord` (`officialRecordId`), `addCertification` (`certificationId`), `addEvaluation` (`evaluationId`), `assignOfficial` (`assignmentId`), `addSuspension` (`suspensionId`), `addConflictDeclaration` (`declarationId`) and `addCertificationRequirement` (`requirementId`).

**Rollback**: When `rollbackOnError` is `true`, the engine snapshots state before execution and restores it if any directive fails.

---

## Constants

All officiating constants are available via the aggregate export:

```ts
import { officiatingConstants } from 'competition-factory';

const {
  // Certification status
  CERT_ACTIVE,
  CERT_EXPIRED,
  CERT_SUSPENDED,
  CERT_REVOKED,
  CERT_PENDING_RENEWAL,
  // Evaluation status
  EVAL_DRAFT,
  EVAL_SUBMITTED,
  EVAL_REVIEWED,
  EVAL_APPROVED,
  EVAL_REJECTED,
  // Assignment status
  ASSIGN_PROPOSED,
  ASSIGN_CONFIRMED,
  ASSIGN_DECLINED,
  ASSIGN_CANCELLED,
  ASSIGN_COMPLETED,
  // Transition maps
  VALID_CERTIFICATION_TRANSITIONS,
  VALID_EVALUATION_TRANSITIONS,
  VALID_ASSIGNMENT_TRANSITIONS,
  // Terminal / editable states
  CERTIFICATION_TERMINAL,
  EVALUATION_TERMINAL,
  ASSIGNMENT_TERMINAL,
  EVALUATION_EDITABLE,
  // Evaluation scale
  EVALUATION_SCALE_OPTIONS,
} = officiatingConstants;
```

---

## Types

```ts
import type {
  OfficialRecord,
  OfficialRecords,
  OfficialCertification,
  OfficialEvaluation,
  OfficialAssignment,
  OfficialSuspension,
  CertificationRequirement,
  EvaluationPolicy,
  EvaluationSection,
  EvaluationCriterion,
  EvaluationScore,
  EvaluationFormField,
  CertificationStatus,
  EvaluationStatus,
  AssignmentStatus,
  OfficialRoleSubtype,
  CertificationFamily,
  CertificationLevel,
  ScoringType,
  ScoringMethod,
  OfficiatingDirective,
  OfficiatingDirectives,
} from 'competition-factory';
```

### Key Type Enums

| Type                  | Values                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `OfficialRoleSubtype` | `CHAIR_UMPIRE`, `LINE_UMPIRE`, `REFEREE`, `CHIEF_UMPIRE`, `DEPUTY_REFEREE`, `REVIEW_OFFICIAL`, `COURT_SUPERVISOR` |
| `CertificationFamily` | `UMPIRE`, `REFEREE`, `CHIEF_UMPIRE`, `REVIEW_OFFICIAL`                                                            |
| `CertificationLevel`  | `WHITE_BADGE`, `BRONZE_BADGE`, `SILVER_BADGE`, `GOLD_BADGE`                                                       |
| `ScoringType`         | `NUMERIC`, `SCALE`, `CHECKLIST`, `TEXT`                                                                           |
| `ScoringMethod`       | `WEIGHTED_AVERAGE`, `SIMPLE_AVERAGE`, `SUM`                                                                       |
