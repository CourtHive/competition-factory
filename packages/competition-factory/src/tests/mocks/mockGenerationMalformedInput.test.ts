import { getParticipantsCount } from '@Generators/mocks/getParticipantsCount';
import { simulationGovernor } from '@Assemblies/governors';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { MALE, OTHER } from '@Constants/genderConstants';

describe('mock generation from malformed input', () => {
  it('refuses a profile gender outside the gender vocabulary and counts a short code as its gender', () => {
    for (const eventType of [SINGLES, DOUBLES]) {
      for (const gender of ['UNKNOWN', OTHER]) {
        const result: any = getParticipantsCount({
          drawProfiles: [{ drawSize: 4, gender, eventType }],
          participantsProfile: {},
          eventProfiles: [],
        });
        expect(result.error).toEqual(INVALID_VALUES);
        expect(result.context).toEqual({ gender });
      }
      const { gendersCount }: any = getParticipantsCount({
        drawProfiles: [{ drawSize: 4, gender: 'M', eventType }],
        participantsProfile: {},
        eventProfiles: [],
      });
      expect(gendersCount[MALE]).toEqual(eventType === DOUBLES ? 8 : 4);
      expect(gendersCount.M).toBeUndefined();
    }
  });

  it('refuses an event or draw gender outside the gender vocabulary', () => {
    for (const gender of ['UNKNOWN', OTHER]) {
      for (const eventProfile of [
        { eventType: TEAM, gender, drawProfiles: [{ drawSize: 4 }] },
        { eventType: SINGLES, gender, drawProfiles: [{ drawSize: 4 }] },
        { eventType: SINGLES, drawProfiles: [{ drawSize: 4, gender }] },
      ]) {
        const result: any = mocksEngine.generateTournamentRecord({ eventProfiles: [eventProfile] } as any);
        expect(result.error).toEqual(INVALID_VALUES);
        expect(result.context).toEqual({ gender });
      }
    }
  });

  it('copies a recognised event gender onto the default TEAM collections', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventType: TEAM, gender: MALE, drawProfiles: [{ drawSize: 4 }] }],
      hydrateCollections: true,
    } as any);
    expect(result.success).toEqual(true);
    const genders = result.tournamentRecord.events[0].tieFormat.collectionDefinitions.map(({ gender }: any) => gender);
    expect(genders).toEqual([MALE, MALE]);
  });

  it('completes nothing in a draw definition without structures', () => {
    let result: any = simulationGovernor.completeDrawMatchUps({ drawDefinition: { drawId: 'noStructures' } } as any);
    expect(result.error).toBeUndefined();
    expect(result.completedCount).toEqual(0);
  });
});
