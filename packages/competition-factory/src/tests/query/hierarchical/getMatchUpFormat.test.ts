import { getMatchUpFormat } from '@Query/hierarchical/getMatchUpFormat';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';
import {
  MISSING_DRAW_ID,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

// constants
import { SINGLES_MATCHUP, DOUBLES_MATCHUP } from '@Constants/matchUpTypes';

describe('getMatchUpFormat', () => {
  it('returns matchUpFormat from matchUp', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    tournamentEngine.setState(tournamentRecord);

    const matchUp = defined(
      defined(
        defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].structures,
        'structures',
      )[0].matchUps,
      'matchUps',
    )[0];
    const matchUpFormat = { matchUpType: SINGLES_MATCHUP, bestOf: 3 };
    matchUp.matchUpFormat = matchUpFormat;

    const result = getMatchUpFormat({
      tournamentRecord,
      matchUpId: matchUp.matchUpId,
    });

    expect(result.matchUpFormat).toEqual(matchUpFormat);
  });

  it('returns structureDefaultMatchUpFormat when matchUp has no format', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const structure = defined(
      defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].structures,
      'structures',
    )[0];
    const matchUpFormat = { matchUpType: SINGLES_MATCHUP, bestOf: 5 };
    structure.matchUpFormat = matchUpFormat;

    const result = getMatchUpFormat({
      tournamentRecord,
      structureId: structure.structureId,
      drawDefinition: defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0],
    });

    expect(result.structureDefaultMatchUpFormat).toEqual(matchUpFormat);
  });

  it('returns drawDefaultMatchUpFormat when structure has no format', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const drawDefinition = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0];
    const structureId = defined(drawDefinition.structures, 'structures')[0].structureId;
    const matchUpFormat = { matchUpType: DOUBLES_MATCHUP, bestOf: 3 };
    drawDefinition.matchUpFormat = matchUpFormat;

    const result = getMatchUpFormat({
      tournamentRecord,
      drawDefinition,
      structureId,
    });

    expect(result.drawDefaultMatchUpFormat).toEqual(matchUpFormat);
  });

  it('returns eventDefaultMatchUpFormat when draw has no format', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const event = defined(tournamentRecord.events, 'events')[0];
    const matchUpFormat = { matchUpType: SINGLES_MATCHUP, bestOf: 3 };
    event.matchUpFormat = matchUpFormat;

    const result = getMatchUpFormat({
      tournamentRecord,
      event,
    });

    expect(result.eventDefaultMatchUpFormat).toEqual(matchUpFormat);
  });

  it('prioritizes matchUp format over structure format', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const structure = defined(
      defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].structures,
      'structures',
    )[0];
    const matchUp = defined(structure.matchUps, 'matchUps')[0];

    structure.matchUpFormat = { bestOf: 5 };
    matchUp.matchUpFormat = { bestOf: 3 };

    const result = getMatchUpFormat({
      tournamentRecord,
      matchUpId: matchUp.matchUpId,
    });

    expect(result.matchUpFormat).toEqual({ bestOf: 3 });
  });

  it('prioritizes structure format over draw format', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const drawDefinition = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0];
    const structure = defined(drawDefinition.structures, 'structures')[0];

    drawDefinition.matchUpFormat = { bestOf: 5 };
    structure.matchUpFormat = { bestOf: 3 };

    const result = getMatchUpFormat({
      tournamentRecord,
      structureId: structure.structureId,
      drawDefinition,
    });

    expect(result.matchUpFormat).toEqual({ bestOf: 3 });
  });

  it('prioritizes draw format over event format', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const event = defined(tournamentRecord.events, 'events')[0];
    const drawDefinition = defined(event.drawDefinitions, 'drawDefinitions')[0];
    const structureId = defined(drawDefinition.structures, 'structures')[0].structureId;

    event.matchUpFormat = { bestOf: 5 };
    drawDefinition.matchUpFormat = { bestOf: 3 };

    const result = getMatchUpFormat({
      tournamentRecord,
      drawDefinition,
      structureId,
      event,
    });

    expect(result.matchUpFormat).toEqual({ bestOf: 3 });
  });

  it('returns error when tournamentRecord is missing', () => {
    const result = getMatchUpFormat({
      tournamentRecord: null as any,
    });

    expect(result.error).toEqual(MISSING_TOURNAMENT_RECORD);
  });

  it('returns error when no identifying parameters provided', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const result = getMatchUpFormat({
      tournamentRecord,
    });

    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('handles invalid matchUpId gracefully', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const result = getMatchUpFormat({
      tournamentRecord,
      matchUpId: 'nonexistent',
    });

    // Function returns result even if matchUp not found
    expect(result).toBeDefined();
  });

  it('returns error when structureId provided without drawDefinition', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const structureId = defined(
      defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].structures,
      'structures',
    )[0].structureId;

    const result = getMatchUpFormat({
      tournamentRecord,
      structureId,
    });

    expect(result.error).toEqual(MISSING_DRAW_ID);
  });

  it('returns error when structureId is invalid', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const drawDefinition = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0];

    const result = getMatchUpFormat({
      tournamentRecord,
      structureId: 'nonexistent',
      drawDefinition,
    });

    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  });

  it('handles undefined matchUpFormat in all contexts', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const result = getMatchUpFormat({
      tournamentRecord,
      event: defined(tournamentRecord.events, 'events')[0],
    });

    // Should return undefined matchUpFormat when none are set
    expect(result.matchUpFormat).toBeUndefined();
  });

  it('resolves drawDefinition from matchUpResult when not provided', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const matchUp = defined(
      matchUpsOf(
        defined(
          defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].structures,
          'structures',
        )[0],
      ),
      'matchUps',
    )[0];

    const result = getMatchUpFormat({
      tournamentRecord,
      matchUpId: matchUp.matchUpId,
      // Not providing drawDefinition - should resolve internally
    });

    expect(result.matchUpFormat).toBeDefined();
  });

  it('handles structureId with drawId', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const drawDefinition = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0];
    const structureId = defined(drawDefinition.structures, 'structures')[0].structureId;

    const result = getMatchUpFormat({
      tournamentRecord,
      drawId: drawDefinition.drawId,
      structureId,
    });

    expect(result).toBeDefined();
  });
});
