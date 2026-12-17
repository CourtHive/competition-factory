import { resolveTieFormat } from '@courthive/competition-catalogue';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { SINGLES, TEAM } from '@Constants/eventConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  SINGLE_ELIMINATION,
  CURTIS_CONSOLATION,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A BYE placed while a draw is generated clears a result nobody entered, and a team with no line-up is placed with
 * none. Neither leaves a key that holds nothing. Read off the draw as it is generated: the mock engine's own records
 * are cleaned of such keys.
 */
const RESULT_KEYS = new Set(['winningSide', 'score', 'lineUp']);

function emptyResultKeys(element: any, path = ''): string[] {
  if (!element || typeof element !== 'object') return [];
  return Object.entries(element).flatMap(([key, value]) =>
    value === undefined && RESULT_KEYS.has(key) ? [`${path}/${key}`] : emptyResultKeys(value, `${path}/${key}`),
  );
}

it.each([
  [SINGLE_ELIMINATION, SINGLES],
  [COMPASS, SINGLES],
  [FEED_IN_CHAMPIONSHIP, SINGLES],
  [DOUBLE_ELIMINATION, SINGLES],
  [CURTIS_CONSOLATION, SINGLES],
  [FIRST_MATCH_LOSER_CONSOLATION, SINGLES],
  [SINGLE_ELIMINATION, TEAM],
  [COMPASS, TEAM],
])('a %s draw of %s generated with BYEs holds no empty result key', (drawType, eventType) => {
  mocksEngine.generateTournamentRecord({
    eventProfiles: [{ eventId: 'e', eventType, participantsProfile: { participantsCount: 13 } }],
    nonRandom: 400101,
    setState: true,
  });
  const { drawDefinition, error } = tournamentEngine.generateDrawDefinition({
    tieFormat: eventType === TEAM ? resolveTieFormat('DOMINANT_DUO') : undefined,
    automated: true,
    eventId: 'e',
    drawSize: 16,
    drawType,
  });
  expect(error).toBeUndefined();
  // the draw does hold the BYEs the writers cleared
  const matchUps = drawDefinition.structures.flatMap((structure: any) => structure.matchUps ?? []);
  expect(matchUps.filter(({ matchUpStatus }: any) => matchUpStatus === BYE).length).toBeGreaterThan(0);
  expect(emptyResultKeys(drawDefinition)).toEqual([]);
});
