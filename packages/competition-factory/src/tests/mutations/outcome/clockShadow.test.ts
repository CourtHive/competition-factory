import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import * as outcomeApply from '@Mutate/matchUps/outcome/apply';
import { defined } from '@Tests/helpers/defined';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import { setClock } from '@Tools/clock';

afterEach(() => {
  setClock();
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
  vi.restoreAllMocks();
});

it('applies temporal phases without invoking value methods on caller-owned draw extensions', () => {
  setClock('2026-01-01T00:00:00.000Z');
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ nonRandom: 1, drawProfiles: [{ drawSize: 2 }] });
  const event = defined(tournamentRecord.events, 'events')[0];
  const drawDefinition = defined(event.drawDefinitions, 'drawDefinitions')[0];
  const structure = defined(drawDefinition.structures, 'structures')[0];
  const matchUp = defined(matchUpsOf(structure), 'matchUps')[0];
  const date = new Date('2025-01-01T00:00:00Z');
  const set = new Set([date]);
  const map = new Map([['date', date]]);
  const dateMethod = vi.spyOn(date, 'getTime');
  const setIterator = vi.spyOn(set, Symbol.iterator);
  const mapIterator = vi.spyOn(map, Symbol.iterator);
  const sparse = new Array<unknown>(2);
  sparse[1] = 1;
  drawDefinition.extensions = [
    {
      name: 'shared-extension-values',
      value: {
        first: date,
        again: date,
        set,
        map,
        empty: Object.assign(Object.create(null), { value: undefined }),
        sparse,
      },
    },
  ];
  const { outcome } = generateOutcomeFromScoreString({ scoreString: '6-1 6-2', matchUpFormat: 'SET3-S:6/TB7' });
  deleteNotices();
  setSubscriptions({
    subscriptions: Object.fromEntries(
      ['modifyMatchUp', 'modifyDrawDefinition', 'updateInContextMatchUp'].map((topic) => [topic, () => undefined]),
    ),
  });
  let reads = 0;
  setClock(() => Date.parse('2026-01-02T00:00:00Z') + ++reads);
  const applyPhases = vi.spyOn(outcomeApply, 'applyTemporalPhases');

  const result = setMatchUpStatus({ tournamentRecord, drawDefinition, matchUpId: matchUp.matchUpId, outcome });

  expect(result).toMatchObject({ success: true });
  expect(applyPhases).toHaveBeenCalledTimes(1);
  expect(dateMethod).not.toHaveBeenCalled();
  expect(setIterator).not.toHaveBeenCalled();
  expect(mapIterator).not.toHaveBeenCalled();
});
