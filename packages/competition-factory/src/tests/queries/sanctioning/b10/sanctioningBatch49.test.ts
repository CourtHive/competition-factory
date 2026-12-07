import { getCalendarConflicts, validateProposal } from '@Assemblies/governors/sanctioningGovernor';
import { afterEach, describe, expect, it } from 'vitest';

// Fixtures
import { POLICY_SANCTIONING_GENERIC } from '@Fixtures/policies/POLICY_SANCTIONING_GENERIC';

// types
import type { SanctioningPolicy, SanctioningRecord, TournamentProposal } from '@Types/sanctioningTypes';

// constants
import { PICKLEBALL, TENNIS } from '@Constants/disciplineConstants';
import { DRAFT } from '@Constants/sanctioningConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';

function proposalWith(overrides?: Partial<TournamentProposal>): TournamentProposal {
  return {
    tournamentName: 'Proposed Open',
    proposedStartDate: '2027-06-15',
    proposedEndDate: '2027-06-17',
    events: [{ eventName: 'Singles', eventType: SINGLES_EVENT }],
    ...overrides,
  };
}

function recordWith(proposal: TournamentProposal): SanctioningRecord {
  return {
    sanctioningId: 'sanc-049',
    status: DRAFT,
    version: 1,
    createdAt: '2027-01-01',
    updatedAt: '2027-01-01',
    applicant: { organisationId: 'org-049' },
    governingBodyId: 'gov-049',
    proposal,
  } as SanctioningRecord;
}

const policy = (tier: Record<string, any>): SanctioningPolicy => ({
  ...POLICY_SANCTIONING_GENERIC,
  requireInsurance: false,
  requireEndorsement: false,
  tiers: [{ tierName: 'T', tierLevel: 1, ...tier }],
});

const sanctioningTier = { system: 'TEST', value: 'T' };

describe('getCalendarConflicts — radius rule covers every proposed venue', () => {
  const far = { venueName: 'Far', coordinates: { latitude: 10, longitude: 10 } };
  const near = { venueName: 'Near', coordinates: { latitude: 40, longitude: -75 } };
  const existing = {
    tournamentName: 'Neighbour Open',
    startDate: '2027-06-15',
    endDate: '2027-06-17',
    coordinates: { latitude: 40.01, longitude: -75.01 },
  };

  it.each([
    ['near venue second', [far, near]],
    ['near venue first', [near, far]],
  ])('finds the overlapping event with the %s', (_label, venues) => {
    let result: any = getCalendarConflicts({
      sanctioningRecord: recordWith(proposalWith({ venues })),
      calendarContext: { existingEvents: [existing], calendarRules: { proximityRadiusKm: 50 } },
    });
    expect(result.success).toBe(true);
    const proximity = result.errors.filter((c: any) => c.type === 'PROXIMITY');
    expect(proximity).toHaveLength(1);
    expect(proximity[0].conflictingEvent).toEqual(existing);
  });
});

describe('getCalendarConflicts — weekly limit uses calendar dates', () => {
  const ORIGINAL_TZ = process.env.TZ;
  afterEach(() => {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
  });

  // 2027-06-19 is a Saturday and 2027-06-20 the following Sunday: different Sunday-start weeks.
  const run = () =>
    getCalendarConflicts({
      sanctioningRecord: recordWith(proposalWith({ proposedStartDate: '2027-06-20', proposedEndDate: '2027-06-20' })),
      calendarContext: {
        existingEvents: [{ tournamentName: 'Saturday Open', startDate: '2027-06-19', endDate: '2027-06-19' }],
        calendarRules: { maxEventsPerWeek: 1 },
      },
    });

  it.each(['UTC', 'America/New_York', 'Pacific/Auckland'])('Saturday and Sunday are different weeks in %s', (tz) => {
    process.env.TZ = tz;
    let result: any = run();
    expect(result.conflicts.filter((c: any) => c.type === 'MAX_EVENTS_PER_WEEK')).toHaveLength(0);
  });

  it.each(['UTC', 'America/New_York', 'Pacific/Auckland'])('Monday and Saturday are the same week in %s', (tz) => {
    process.env.TZ = tz;
    let result: any = getCalendarConflicts({
      sanctioningRecord: recordWith(proposalWith({ proposedStartDate: '2027-06-14', proposedEndDate: '2027-06-14' })),
      calendarContext: {
        existingEvents: [{ tournamentName: 'Saturday Open', startDate: '2027-06-19', endDate: '2027-06-19' }],
        calendarRules: { maxEventsPerWeek: 1 },
      },
    });
    expect(result.conflicts.filter((c: any) => c.type === 'MAX_EVENTS_PER_WEEK')).toHaveLength(1);
  });
});

describe('validateProposal — draw size of zero is a value', () => {
  it.each([0, 8])('refuses draw size %s for a tier restricted to sixteen', (drawSize) => {
    let result: any = validateProposal({
      proposal: proposalWith({ events: [{ eventName: 'S', eventType: SINGLES_EVENT, drawSize }] }),
      sanctioningPolicy: policy({ allowedDrawSizes: [16] }),
      sanctioningTier,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.map((i: any) => i.field)).toContain('events[0].drawSize');
  });

  it('accepts draw size sixteen', () => {
    let result: any = validateProposal({
      proposal: proposalWith({ events: [{ eventName: 'S', eventType: SINGLES_EVENT, drawSize: 16 }] }),
      sanctioningPolicy: policy({ allowedDrawSizes: [16] }),
      sanctioningTier,
    });
    expect(result.errors.map((i: any) => i.field)).not.toContain('events[0].drawSize');
  });
});

describe('validateProposal — maximum qualifying draw size of zero allows none', () => {
  it.each([0, 4])('refuses an eight-place qualifying draw when the maximum is %s', (maxQualifyingDrawSize) => {
    let result: any = validateProposal({
      proposal: proposalWith({ events: [{ eventName: 'S', eventType: SINGLES_EVENT, qualifyingDrawSize: 8 }] }),
      sanctioningPolicy: policy({ qualifyingAllowed: true, maxQualifyingDrawSize }),
      sanctioningTier,
    });
    const issue = result.errors.find((i: any) => i.field === 'events[0].qualifyingDrawSize');
    expect(issue).toBeDefined();
    expect(issue.message).toContain(`exceeds maximum ${maxQualifyingDrawSize}`);
  });

  it('accepts no qualifying draw when the maximum is zero', () => {
    let result: any = validateProposal({
      proposal: proposalWith({ events: [{ eventName: 'S', eventType: SINGLES_EVENT, qualifyingDrawSize: 0 }] }),
      sanctioningPolicy: policy({ qualifyingAllowed: true, maxQualifyingDrawSize: 0 }),
      sanctioningTier,
    });
    expect(result.errors.map((i: any) => i.field)).not.toContain('events[0].qualifyingDrawSize');
  });
});

describe('validateProposal — tournament-level discipline is checked', () => {
  it('refuses a disallowed discipline declared on the proposal', () => {
    let result: any = validateProposal({
      proposal: proposalWith({ discipline: PICKLEBALL }),
      sanctioningPolicy: policy({ allowedDisciplines: [TENNIS] }),
      sanctioningTier,
    });
    expect(result.valid).toBe(false);
    const issue = result.errors.find((i: any) => i.field === 'discipline');
    expect(issue).toBeDefined();
    expect(issue.message).toContain(PICKLEBALL);
  });

  it('accepts an allowed discipline declared on the proposal', () => {
    let result: any = validateProposal({
      proposal: proposalWith({ discipline: TENNIS }),
      sanctioningPolicy: policy({ allowedDisciplines: [TENNIS] }),
      sanctioningTier,
    });
    expect(result.errors.filter((i: any) => i.field.includes('discipline'))).toHaveLength(0);
  });
});
