import { getParticipantId } from '@Functions/global/extractors';
import { pairingHash } from './generateCandidate';

import type { MatchUp } from '@Types/tournamentTypes';

export function getEncounters({ matchUps }: { matchUps: MatchUp[] }) {
  const encounters: string[] = [];

  for (const matchUp of matchUps) {
    // an encounter is two entrants who met: a stored match without sides, or with a side not yet assigned, is none
    const participantIds = (matchUp.sides ?? []).map(getParticipantId);
    const [p1, p2] = participantIds;
    if (participantIds.length === 2 && p1 && p2) {
      const pairing = pairingHash(p1, p2);
      if (!encounters.includes(pairing)) encounters.push(pairing);
    }
  }

  return { encounters };
}
