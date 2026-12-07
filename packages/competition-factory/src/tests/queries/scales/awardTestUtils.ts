import type { StructureParticipation } from '@Types/factoryTypes';
import type { Participant } from '@Types/tournamentTypes';
import type { PointAward } from '@Types/rankingTypes';

// One row per individual for its first draw: win counts, finishing range and the points awarded for THAT draw.
// An individual without a draw has no win counts or range; any award it holds is still reported.
export const getFpMap = (participants, personPoints: Record<string, Partial<PointAward>[]>) =>
  participants
    .filter((p: Pick<Participant, 'person'>) => p.person)
    .map((participant) => {
      const draw = participant.draws?.[0];
      const awards = personPoints[participant.person.personId] ?? [];
      const award = draw ? awards.find((candidate) => candidate.drawId === draw.drawId) : awards[0];
      return [
        (draw?.structureParticipation ?? []).map(({ winCount }: Pick<StructureParticipation, 'winCount'>) => winCount),
        draw?.finishingPositionRange?.join('-'),
        award?.points,
      ];
    });

// individuals without a draw sort last
const firstFinishingPosition = (participant: { draws?: { finishingPositionRange?: number[] }[] }) =>
  participant.draws?.[0]?.finishingPositionRange?.[0] ?? Number.MAX_SAFE_INTEGER;

export const finishingPositionSort = (a, b) => firstFinishingPosition(a) - firstFinishingPosition(b);
