import { getParticipantId } from '@Functions/global/extractors';
import { pairingHash } from './generateCandidate';

import type { MatchUp } from '@Types/tournamentTypes';

export function getEncounters({ matchUps }: { matchUps: MatchUp[] }) {
  const encounters: string[] = [];

  for (const matchUp of matchUps) {
    // TODO(B10): A stored match without sides throws here. An empty side contributes a blank ID.
    const participantIds: (string | undefined)[] = matchUp.sides!.map(getParticipantId);
    if (participantIds.length === 2) {
      const [p1, p2] = participantIds;
      const pairing = pairingHash(p1, p2);
      if (!encounters.includes(pairing)) encounters.push(pairing);
    }
  }

  return { encounters };
}
