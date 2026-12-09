import type { StructureParticipation } from '@Types/factoryTypes';
import type { Person } from '@Types/tournamentTypes';
import type { PointAward } from '@Types/rankingTypes';

// the fields of a `withRankingProfile` participant read here
type RankedDraw = {
  drawId?: string;
  finishingPositionRange?: number[];
  structureParticipation?: Pick<StructureParticipation, 'winCount'>[];
};
type RankedParticipant = { person?: Pick<Person, 'personId'>; draws?: RankedDraw[] };
/** win counts per structure, the finishing range ('1-1'), and the points awarded for the draw */
type FpRow = [StructureParticipation['winCount'][], string | undefined, PointAward['points'] | undefined];

// One row per individual for its first draw: win counts, finishing range and the points awarded for THAT draw.
// An individual without a draw has no win counts or range; any award it holds is still reported.
export const getFpMap = (participants: RankedParticipant[], personPoints: Record<string, Partial<PointAward>[]>) =>
  participants
    .filter((p): p is RankedParticipant & { person: Pick<Person, 'personId'> } => !!p.person)
    .map((participant): FpRow => {
      const draw = participant.draws?.[0];
      const awards = personPoints[participant.person.personId] ?? [];
      const award = draw ? awards.find((candidate) => candidate.drawId === draw.drawId) : awards[0];
      return [
        (draw?.structureParticipation ?? []).map(({ winCount }) => winCount),
        draw?.finishingPositionRange?.join('-'),
        award?.points,
      ];
    });

// individuals without a draw sort last
const firstFinishingPosition = (participant: RankedParticipant) =>
  participant.draws?.[0]?.finishingPositionRange?.[0] ?? Number.MAX_SAFE_INTEGER;

export const finishingPositionSort = (a: RankedParticipant, b: RankedParticipant) =>
  firstFinishingPosition(a) - firstFinishingPosition(b);
