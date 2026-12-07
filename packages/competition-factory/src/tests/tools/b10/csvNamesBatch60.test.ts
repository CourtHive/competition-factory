import { stringSort } from '@Functions/sorters/stringSort';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { capitalizeFirst } from '@Tools/strings';
import * as tools from '@Assemblies/tools';
import { describe, expect, it } from 'vitest';

// constants
import { AD_HOC } from '@Constants/drawDefinitionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';

describe('JSON2CSV values', () => {
  it('a score of 0 is exported as 0, an absent score as an empty cell', () => {
    const rows = [{ name: 'A', score: 0 }, { name: 'B', score: 3 }, { name: 'C' }];
    let result: any = tools.JSON2CSV(rows);
    expect(result).toEqual('"name","score"\r\n"A","0"\r\n"B","3"\r\n"C",""');

    result = tools.JSON2CSV(rows, { columnTransform: { points: ['score', 'fallback'] } });
    expect(result).toEqual('"name","points"\r\n"A","0"\r\n"B","3"\r\n"C",""');
  });

  it('a column holding only zeros is not removed as empty', () => {
    let result: any = tools.JSON2CSV([{ a: 1, b: 0 }], { removeEmptyColumns: true });
    expect(result).toEqual('"a","b"\r\n"1","0"');
  });

  it('a null venue is exported as an empty cell instead of throwing', () => {
    const rows = [
      { player: 'A', venue: { name: 'Court House' } },
      { player: 'B', venue: null },
    ];
    let result: any = tools.JSON2CSV(rows, { columnAccessors: ['player', 'venue.name'] });
    expect(result).toEqual('"player","venue.name"\r\n"A","Court House"\r\n"B",""');

    result = tools.flattenJSON({ venue: null });
    expect(result).toEqual({ venue: null });
    expect(tools.flattenJSON(null)).toEqual(false);
  });

  it('an empty final column is removed like an empty middle column', () => {
    let result: any = tools.JSON2CSV([{ a: 1, b: '', c: 3, d: '' }], { removeEmptyColumns: true });
    expect(result).toEqual('"a","c"\r\n"1","3"');
  });
});

describe('JSON2CSV escaping', () => {
  it('a quote inside a player name is doubled per RFC 4180', () => {
    let result: any = tools.JSON2CSV([{ name: 'Robert "Bob" Smith' }]);
    expect(result).toEqual('"name"\r\n"Robert ""Bob"" Smith"');
  });

  it('a comma in a venue name keeps transformed JSON aligned to its headers', () => {
    const rows = [{ venue: 'Court House, North', league: 'Metro' }];
    let result: any = tools.JSON2CSV(rows, { returnTransformedJSON: true });
    expect(result).toEqual([{ venue: '"Court House, North"', league: '"Metro"' }]);
    expect(Object.keys(result[0])).not.toContain('undefined');
  });
});

describe('JSON2CSV options', () => {
  it('reusing export options leaves the caller accessor list unchanged', () => {
    const options = {
      includeTransformAccessors: true,
      columnAccessors: ['name'],
      columnTransform: { full: ['first', 'last'] },
    };
    const rows = [{ name: 'n', first: 'f', last: 'l' }];
    const first: any = tools.JSON2CSV(rows, options);
    const second: any = tools.JSON2CSV(rows, options);
    expect(options.columnAccessors).toEqual(['name']);
    expect(second).toEqual(first);
  });
});

describe('name formatting', () => {
  it('keeps internal capitals and capitalises each hyphen or apostrophe segment', () => {
    expect(capitalizeFirst('McDonald')).toEqual('McDonald');
    expect(capitalizeFirst('Smith-Jones')).toEqual('Smith-Jones');
    expect(capitalizeFirst('smith-jones')).toEqual('Smith-Jones');
    expect(capitalizeFirst("o'brien")).toEqual("O'Brien");
    expect(capitalizeFirst("O'BRIEN")).toEqual("O'Brien");
    // ordinary and all-caps input keep the existing casing rule
    expect(capitalizeFirst('SMITH')).toEqual('Smith');
    expect(capitalizeFirst('mary ann')).toEqual('Mary Ann');
    expect(capitalizeFirst('VOLUNTARY CONSOLATION')).toEqual('Voluntary Consolation');
  });

  it('regenerateParticipantNames stores names matching the person records', () => {
    const personData = [
      { firstName: 'Mary', lastName: 'McDonald' },
      { firstName: 'Anne', lastName: 'Smith-Jones' },
    ];
    mocksEngine.generateTournamentRecord({ participantsProfile: { personData, participantsCount: 2 }, setState: true });

    let result: any = tournamentEngine.regenerateParticipantNames({
      formats: { INDIVIDUAL: { personFormat: 'First Last' } },
    });
    expect(result.success).toEqual(true);

    const names = tournamentEngine
      .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
      .participants.map(({ participantName }) => participantName)
      .sort(stringSort);
    expect(names).toEqual(['Anne Smith-Jones', 'Mary McDonald']);
  });
});

describe('ID comparison', () => {
  const composed = 'P-é';
  const decomposed = 'P-é';

  it('distinct IDs that differ only by accent encoding never compare equal', () => {
    expect(stringSort(composed, decomposed)).not.toEqual(0);
    expect(Math.sign(stringSort(composed, decomposed))).toEqual(-Math.sign(stringSort(decomposed, composed)));
    expect([composed, decomposed].sort(stringSort)).toEqual([decomposed, composed].sort(stringSort));
  });

  function secondRoundMaxDiff(participantIds: string[]) {
    tournamentEngine.reset();
    tournamentEngine.newTournamentRecord();
    const participants = participantIds.map((participantId, i) => ({
      participantId,
      participantType: INDIVIDUAL,
      participantRole: 'COMPETITOR',
      person: { standardFamilyName: `Family${i}`, standardGivenName: `Given${i}` },
    }));
    let result: any = tournamentEngine.addParticipants({ participants });
    expect(result.success).toEqual(true);
    tournamentEngine.addEvent({ event: { eventName: 'Ad hoc', eventId: 'eventId' } });
    result = tournamentEngine.addEventEntries({ eventId: 'eventId', participantIds });
    expect(result.success).toEqual(true);

    result = tournamentEngine.generateDrawDefinition({
      drawType: AD_HOC,
      eventId: 'eventId',
      automated: true,
      roundsCount: 1,
      drawSize: 2,
    });
    expect(result.success).toEqual(true);
    const drawId = result.drawDefinition.drawId;
    result = tournamentEngine.addDrawDefinition({ eventId: 'eventId', drawDefinition: result.drawDefinition });
    expect(result.success).toEqual(true);

    result = tournamentEngine.drawMatic({ drawId, encounterValue: 100 });
    expect(result.success).toEqual(true);
    // maxDiff is the largest encounter or same-team weighting among the chosen pairings
    return result.roundResults[0].maxDiff;
  }

  it('drawMatic penalises a repeat encounter whatever the ID spelling', () => {
    const ordinary = secondRoundMaxDiff(['P-a', 'P-b']);
    expect(ordinary).toEqual(100);
    expect(secondRoundMaxDiff([composed, decomposed])).toEqual(ordinary);
    expect(secondRoundMaxDiff([decomposed, composed])).toEqual(ordinary);
  });
});
