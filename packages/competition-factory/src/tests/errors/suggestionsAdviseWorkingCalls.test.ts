import { getSuggestions } from '../../errors/suggestions';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { INVALID_RECORDS } from '@Constants/errorConditionConstants';

const seeded = ['ERR_MISSING_TOURNAMENT', 'ERR_MISSING_TOURNAMENTS', 'ERR_MISSING_DRAWDEF', 'ERR_MISSING_EVENT_ID'];

it('the setState call a suggestion names loads the record', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord();
  // the wrapped form is refused, so no suggestion may advise it
  expect(tournamentEngine.setState({ tournamentRecord } as any).error).toEqual(INVALID_RECORDS);
  expect(tournamentEngine.setState(tournamentRecord).success).toBe(true);

  expect(getSuggestions('ERR_MISSING_TOURNAMENT').join(' ')).toContain('setState(tournamentRecord)');
  expect(getSuggestions('ERR_MISSING_TOURNAMENTS').join(' ')).toContain('setState(tournamentRecords)');
});

it('no suggestion advises a wrapped setState or passing a record object directly', () => {
  for (const code of seeded) {
    const text = getSuggestions(code).join(' ');
    expect(text).not.toMatch(/setState\(\{/);
    expect(text).not.toMatch(/directly/);
  }
});
