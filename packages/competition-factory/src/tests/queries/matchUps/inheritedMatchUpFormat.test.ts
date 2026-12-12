import { inheritedMatchUpFormat, inheritedMatchUpType } from '@Query/hierarchical/inheritedMatchUpFormat';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DOUBLES, SINGLES, TEAM } from '@Constants/matchUpTypes';

/**
 * A matchUp's format and type are inherited from where they are stored, and reading them needs no hydration: the
 * answer is the one a matchUp in context carries.
 */
const OWN = 'SET1-S:4/TB7';
const STRUCTURE = 'SET3-S:4/TB7';
const DRAW = 'SET3-S:6/TB7';
const EVENT = 'SET5-S:6/TB7';

it('reads the nearest stored format: matchUp, structure, draw, event', () => {
  const event = { matchUpFormat: EVENT, eventType: SINGLES } as const;
  const drawDefinition = { matchUpFormat: DRAW };
  const structure = { matchUpFormat: STRUCTURE };
  expect(inheritedMatchUpFormat({ matchUp: { matchUpFormat: OWN }, structure, drawDefinition, event })).toEqual(OWN);
  expect(inheritedMatchUpFormat({ matchUp: {}, structure, drawDefinition, event })).toEqual(STRUCTURE);
  expect(inheritedMatchUpFormat({ matchUp: {}, structure: {}, drawDefinition, event })).toEqual(DRAW);
  expect(inheritedMatchUpFormat({ matchUp: {}, event })).toEqual(EVENT);
  expect(inheritedMatchUpFormat({ matchUp: {} })).toBeUndefined();
});

it("starts a TEAM line from its collection's format, not its own", () => {
  const matchUp = { collectionId: 'c1', matchUpFormat: OWN };
  const collectionDefinition: any = { collectionId: 'c1', matchUpFormat: STRUCTURE, matchUpType: DOUBLES };
  expect(inheritedMatchUpFormat({ matchUp, collectionDefinition, event: { matchUpFormat: EVENT } })).toEqual(STRUCTURE);
  expect(inheritedMatchUpFormat({ matchUp, event: { matchUpFormat: EVENT } })).toEqual(EVENT);
  expect(inheritedMatchUpType({ matchUp, collectionDefinition })).toEqual(DOUBLES);
});

it("reads the type the same way, and never a TEAM event's for its matchUps", () => {
  expect(inheritedMatchUpType({ matchUp: { matchUpType: SINGLES }, drawDefinition: { matchUpType: TEAM } })).toEqual(
    SINGLES,
  );
  expect(inheritedMatchUpType({ matchUp: {}, drawDefinition: { matchUpType: TEAM } })).toEqual(TEAM);
  expect(inheritedMatchUpType({ matchUp: {}, event: { eventType: TEAM } })).toBeUndefined();
  expect(inheritedMatchUpType({ matchUp: {}, event: { eventType: DOUBLES } })).toEqual(DOUBLES);
});

it('gives what a matchUp in context carries, for every matchUp of a draw and of a TEAM draw', () => {
  for (const drawProfile of [
    { drawSize: 8, matchUpFormat: DRAW },
    { drawSize: 4, eventType: TEAM },
  ]) {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [drawProfile as any],
      nonRandom: 7,
    });
    tournamentEngine.setState(tournamentRecord);
    const [event] = tournamentEngine.getTournament().tournamentRecord.events;
    const [drawDefinition] = event.drawDefinitions;
    const inContext = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps;
    expect(inContext.length).toBeGreaterThan(0);
    for (const structure of drawDefinition.structures) {
      for (const dual of structure.matchUps) {
        for (const matchUp of [dual, ...(dual.tieMatchUps ?? [])]) {
          const hydrated = inContext.find((candidate: any) => candidate.matchUpId === matchUp.matchUpId);
          const tieFormat = dual.tieFormat ?? structure.tieFormat ?? drawDefinition.tieFormat ?? event.tieFormat;
          const collectionDefinition = tieFormat?.collectionDefinitions?.find(
            (definition: any) => definition.collectionId === matchUp.collectionId,
          );
          const inheritance = { matchUp, collectionDefinition, structure, drawDefinition, event };
          const matchUpType = inheritedMatchUpType(inheritance);
          expect(matchUpType).toEqual(hydrated.matchUpType);
          expect(matchUpType === TEAM ? undefined : inheritedMatchUpFormat(inheritance)).toEqual(
            hydrated.matchUpFormat,
          );
        }
      }
    }
  }
});
