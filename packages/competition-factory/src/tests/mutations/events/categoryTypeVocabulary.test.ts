import { sanctioningEngine } from '@Assemblies/engines/sanctioning';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { SINGLES } from '@Constants/matchUpTypes';

/** A category's type is AGE, RATING or BOTH: every writer of a category accepts those and refuses anything else. */
const REFUSED = ['LEVEL', 'BOGUS'];
const category = (type: string) => ({ categoryName: 'C', ageCategoryCode: 'U12', type });

const applicant = { organisationId: 'org', organisationName: 'Club', contactName: 'A', contactEmail: 'a@b.test' };
const proposal = (events: any[]) => ({
  tournamentName: 'Open',
  proposedStartDate: '2028-06-01',
  proposedEndDate: '2028-06-07',
  events,
});
const proposed = (type?: string) => ({ eventName: 'E', eventType: SINGLES, ...(type && { category: category(type) }) });

function createWith(events: any[]) {
  sanctioningEngine.reset();
  return sanctioningEngine.createSanctioningRecord({ governingBodyId: 'gov', proposal: proposal(events), applicant });
}

const writers: Record<string, (type: string) => { error?: unknown; success?: boolean }> = {
  addEvent: (type) => {
    mocksEngine.generateTournamentRecord({ setState: true });
    return tournamentEngine.addEvent({ event: { eventName: 'E', category: category(type) } as never });
  },
  modifyEvent: (type) => {
    const { eventIds } = mocksEngine.generateTournamentRecord({ eventProfiles: [{}], setState: true });
    return tournamentEngine.modifyEvent({
      eventUpdates: { category: category(type) } as never,
      eventId: eventIds?.[0],
    });
  },
  mocksEngine: (type) => mocksEngine.generateTournamentRecord({ eventProfiles: [{ category: category(type) }] }),
  setTournamentCategories: (type) => {
    mocksEngine.generateTournamentRecord({ setState: true });
    return tournamentEngine.setTournamentCategories({ categories: [category(type)] });
  },
  addCollectionDefinition: (type) => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT }],
      setState: true,
    });
    return tournamentEngine.addCollectionDefinition({
      collectionDefinition: {
        category: category(type),
        collectionName: 'Extra',
        matchUpType: SINGLES,
        matchUpCount: 1,
        matchUpValue: 1,
      } as never,
      drawId,
    });
  },
  createSanctioningRecord: (type) => createWith([proposed(type)]),
  addEventProposal: (type) => {
    const { sanctioningId } = createWith([proposed()]);
    return sanctioningEngine.addEventProposal({ sanctioningId, eventProposal: proposed(type) as never });
  },
  updateEventProposal: (type) => {
    const { sanctioningId } = createWith([proposed()]);
    const { eventProposalId } = sanctioningEngine.getState().sanctioningRecords[sanctioningId].proposal.events[0];
    return sanctioningEngine.updateEventProposal({
      updates: { category: category(type) } as never,
      eventProposalId,
      sanctioningId,
    });
  },
};

describe('a category type', () => {
  it.each(Object.keys(writers))('%s accepts RATING', (writer) => {
    const result = writers[writer]('RATING');
    expect(result.error).toBeUndefined();
  });

  it.each(Object.keys(writers).flatMap((writer) => REFUSED.map((type) => [writer, type])))(
    '%s refuses %s with INVALID_VALUES',
    (writer, type) => {
      expect(writers[writer](type).error).toEqual(INVALID_VALUES);
    },
  );
});
