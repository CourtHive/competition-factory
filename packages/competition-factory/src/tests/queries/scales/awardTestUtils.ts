import type { StructureParticipation } from '@Types/factoryTypes';
import type { Participant } from '@Types/tournamentTypes';
import type { PointAward } from '@Types/rankingTypes';

export const getFpMap = (participants, personPoints: Record<string, Partial<PointAward>[]>) =>
  participants
    .filter((p: Pick<Participant, 'person'>) => p.person)
    .map((participant) => [
      // TODO(B10): An individual without a draw throws during the award comparison.
      participant.draws[0].structureParticipation.map(
        ({ winCount }: Pick<StructureParticipation, 'winCount'>) => winCount,
      ),
      participant.draws[0].finishingPositionRange.join('-'),
      // TODO(B10): Reversing the draw order changes the finishing range but still reads the first award.
      personPoints[participant.person.personId]?.[0]?.points,
    ]);

export const finishingPositionSort = (a, b) =>
  a.draws[0].finishingPositionRange[0] - b.draws[0].finishingPositionRange[0];
