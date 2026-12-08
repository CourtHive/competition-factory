import asyncGlobalState from '@Server/providers/factory/engines/asyncGlobalState';
import { getMatchUps } from '@Assemblies/engines/matchUp/stateMethods';
import { matchUpEngine } from '@Assemblies/engines/matchUp';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_OBJECT, INVALID_RECORDS, INVALID_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';

const matchUp = (matchUpId: string, drawId = 'draw') => ({ matchUpId, drawId, sides: [] }) as any;

describe('match engine state', () => {
  it('refuses a list with a null entry before storing any match', () => {
    matchUpEngine.reset();
    const result: any = matchUpEngine.setState([matchUp('a'), null] as any);
    expect(result.error).toEqual(INVALID_OBJECT);
    expect(getMatchUps()).toEqual([]);
  });

  it('selects the first match of a list or an ID map, and a new list replaces the old', () => {
    matchUpEngine.reset();
    matchUpEngine.setState([matchUp('a'), matchUp('b')] as any);
    expect(matchUpEngine.getState().matchUpId).toEqual('a');

    matchUpEngine.reset();
    matchUpEngine.setState({ a: matchUp('a'), b: matchUp('b') } as any);
    expect(matchUpEngine.getState().matchUpId).toEqual('a');

    matchUpEngine.setState([matchUp('c')] as any);
    expect(getMatchUps().map((m: any) => m.matchUpId)).toEqual(['c']);
    expect(matchUpEngine.getState().matchUpId).toEqual('c');
  });

  it('clears the drawId on reset', () => {
    matchUpEngine.reset();
    matchUpEngine.setState(matchUp('a', 'd1'));
    expect(matchUpEngine.drawId).toEqual('d1');
    matchUpEngine.reset();
    expect(matchUpEngine.drawId).toBeUndefined();
  });
});

describe('tournament engine state', () => {
  it('refuses an array that lists one tournament twice', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    const result: any = tournamentEngine.setState([tournamentRecord, tournamentRecord]);
    expect(result.error).toEqual(INVALID_RECORDS);
  });
});

describe('example async provider', () => {
  it('refuses a tournament without an ID and clears listeners for an empty subscription map', () => {
    asyncGlobalState.runWithInstanceState(() => {
      expect((asyncGlobalState.setTournamentRecord({} as any) as any).error).toEqual(INVALID_TOURNAMENT_RECORD);
      expect(Object.keys(asyncGlobalState.getTournamentRecords())).not.toContain('undefined');

      asyncGlobalState.setSubscriptions({ subscriptions: { modifyMatchUp: () => undefined } });
      asyncGlobalState.setSubscriptions({ subscriptions: {} });
      expect(asyncGlobalState.getTopics().topics).not.toContain('modifyMatchUp');
    });
  });
});
