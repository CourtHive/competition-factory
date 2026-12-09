import { getRoundRobinGroupMatchUps } from '@Helpers/drawTopology/roundRobin/roundRobinGroups';
import { overlap } from '@Tools/arrays';

import type { PositionAssignment } from '@Types/tournamentTypes';

type Positioned = PositionAssignment & { values?: (string | number)[] };
type Group = (Positioned | undefined)[] & { conflict?: boolean };

export function getAvoidanceConflicts({
  isRoundRobin,
  groupedParticipants,
}: {
  isRoundRobin?: boolean;
  groupedParticipants: Group[];
}) {
  // a round robin conflict is the pair of drawPositions that meet; an elimination conflict is the pair itself
  const avoidanceConflicts: (number[] | Group)[] = [];
  if (isRoundRobin) {
    groupedParticipants.forEach((group: Group) => {
      // a seat with no positioned entry (a qualifier placeholder, or a swap candidate with no opponent) has nothing to
      // conflict with; reading its drawPosition threw
      const participantGroup = group.filter((participant): participant is Positioned => !!participant);
      const drawPositions = participantGroup.map((participant) => participant.drawPosition);
      const uniqueMatchUpGroupings =
        getRoundRobinGroupMatchUps({
          drawPositions,
        }).uniqueMatchUpGroupings ?? [];
      const drawPositionValuesMap = Object.assign(
        {},
        ...participantGroup.map((participant) => ({
          [participant.drawPosition]: participant,
        })),
      );
      uniqueMatchUpGroupings.forEach((grouping) => {
        const avoidanceConflict = overlap(
          drawPositionValuesMap[grouping[0]].values ?? [],
          drawPositionValuesMap[grouping[1]].values ?? [],
        );

        if (avoidanceConflict) {
          avoidanceConflicts.push(grouping);
          group.conflict = true;
        }
      });
    });
  } else {
    groupedParticipants.forEach((matchUpPair: Group) => {
      const avoidanceConflict = overlap(matchUpPair[0]?.values ?? [], matchUpPair[1]?.values ?? []);

      if (avoidanceConflict) {
        avoidanceConflicts.push(matchUpPair);
        matchUpPair.conflict = true;
      }
    });
  }

  return avoidanceConflicts;
}
