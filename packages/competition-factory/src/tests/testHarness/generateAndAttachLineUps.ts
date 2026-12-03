import type { generateLineUps } from '@Generators/participants/generateLineUps';
import type syncEngine from '@Engines/syncEngine';

type FixtureOptions = Omit<Parameters<typeof generateLineUps>[0], 'tournamentRecord' | 'event' | 'drawDefinition'> & {
  drawId?: string;
  eventId?: string;
};

/** Prepare a TEAM fixture whose subsequent match operations need stored draw defaults. */
export function generateAndAttachLineUps(engine: typeof syncEngine, options: FixtureOptions) {
  const generated = engine.generateLineUps(options);
  if (generated.error) return generated;
  const { drawId, eventId } = options;
  const stored = engine.attachGeneratedLineUps({
    drawId,
    eventId,
    lineUps: generated.lineUps,
    participantsToAdd: generated.participantsToAdd,
  });
  return stored.error ? stored : generated;
}
