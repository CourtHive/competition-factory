import { pairingHash } from './generateCandidate';

export function getParticipantPairingValues({
  possiblePairings,
  valueObjects,
}: {
  possiblePairings: Record<string, string[]>;
  valueObjects: Record<string, number>;
}) {
  const pairingValues: Record<string, ReturnType<typeof pairingValue>[]> = {};

  for (const participantId of Object.keys(possiblePairings)) {
    const participantValues = possiblePairings[participantId].map((opponent) => pairingValue(participantId, opponent));
    pairingValues[participantId] = participantValues.sort((a, b) => a.value - b.value);
  }

  function pairingValue(participantId: string, opponent: string) {
    const key = pairingHash(participantId, opponent);
    return { opponent, value: valueObjects[key] };
  }
  return { pairingValues };
}
