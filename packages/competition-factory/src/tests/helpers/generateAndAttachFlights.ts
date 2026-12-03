import type { generateFlightProfile } from '@Generators/drawDefinitions/generateFlightProfile';
import tournamentEngine from '@Engines/syncEngine';

type GenerateArgs = Partial<Parameters<typeof generateFlightProfile>[0]> & { eventId?: string };

export function generateAndAttachFlights({ deleteExisting, ...params }: GenerateArgs & { deleteExisting?: boolean }) {
  const generated = tournamentEngine.generateFlightProfile(params);
  if (generated.error) return generated;
  const eventId = params.eventId;
  const stored = generated.newFlights
    ? tournamentEngine.appendGeneratedFlights({ eventId, flights: generated.newFlights })
    : tournamentEngine.attachFlightProfile({ eventId, flightProfile: generated.flightProfile, deleteExisting });
  return { ...generated, ...stored };
}
