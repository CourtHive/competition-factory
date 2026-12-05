import { getParticipantsCount } from '@Generators/mocks/getParticipantsCount';
import { simulationGovernor } from '@Assemblies/governors';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { MALE } from '@Constants/genderConstants';

describe('mock generation from malformed input', () => {
  it('counts a gender outside the known keys without NaN', () => {
    for (const eventType of [SINGLES, DOUBLES]) {
      const { gendersCount }: any = getParticipantsCount({
        drawProfiles: [{ drawSize: 4, gender: 'UNKNOWN', eventType }],
        participantsProfile: {},
        eventProfiles: [],
      });
      expect(gendersCount.UNKNOWN).toEqual(eventType === DOUBLES ? 8 : 4);
    }
  });

  it('copies only a recognised event gender onto the default TEAM collections', () => {
    const collectionGenders = (gender: string) => {
      let result: any = mocksEngine.generateTournamentRecord({
        eventProfiles: [{ eventType: TEAM, gender, drawProfiles: [{ drawSize: 4 }] }],
        hydrateCollections: true,
      } as any);
      expect(result.success).toEqual(true);
      return result.tournamentRecord.events[0].tieFormat.collectionDefinitions.map(({ gender }: any) => gender);
    };
    expect(collectionGenders(MALE)).toEqual([MALE, MALE]);
    expect(collectionGenders('UNKNOWN')).toEqual([undefined, undefined]);
  });

  it('completes nothing in a draw definition without structures', () => {
    let result: any = simulationGovernor.completeDrawMatchUps({ drawDefinition: { drawId: 'noStructures' } } as any);
    expect(result.error).toBeUndefined();
    expect(result.completedCount).toEqual(0);
  });
});
