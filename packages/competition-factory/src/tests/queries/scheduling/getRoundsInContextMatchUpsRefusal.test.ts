import { getRounds } from '@Query/matchUps/scheduling/getRounds';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

// `inContextMatchUps` is refused unless it is an array of matchUp objects. A misplaced parenthesis had the check ask
// only whether the value was an array, so an array of anything else reached the round derivation. Found by a
// documentation check.

describe('getRounds refuses inContextMatchUps that are not matchUp objects', () => {
  it.each([[['matchUpId']], [[1, 2]], [[null]], [[{}, 'matchUpId']]])('refuses %j', (inContextMatchUps: any) => {
    const result: any = getRounds({ inContextMatchUps });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.inContextMatchUps).toEqual(inContextMatchUps);
  });

  it('refuses a value that is not an array', () => {
    const result: any = getRounds({ inContextMatchUps: { matchUpId: 'm' } as any });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('derives rounds from inContext matchUps, and from none', () => {
    mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
    const { tournamentRecord } = tournamentEngine.getTournament();
    const inContextMatchUps = tournamentEngine.allTournamentMatchUps().matchUps;

    let result: any = getRounds({ inContextMatchUps, tournamentRecord });
    expect(result.error).toBeUndefined();
    expect(result.rounds.length).toEqual(3);

    result = getRounds({ inContextMatchUps: [], tournamentRecord });
    expect(result.error).toBeUndefined();
    expect(result.rounds).toEqual([]);
  });
});
