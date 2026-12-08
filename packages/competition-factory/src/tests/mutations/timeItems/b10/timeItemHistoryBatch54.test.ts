import { getTournamentTimeItem } from '@Query/base/timeItems';
import { getTimeItemValues } from '@Acquire/getTimeItemValues';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MISSING_TIME_ITEMS } from '@Constants/errorConditionConstants';

const ITEM = 'TEST.ITEM';

function withTimeItems(timeItems: any) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord();
  const record: any = tournamentRecord;
  record.timeItems = timeItems;
  tournamentEngine.setState(record);
  return record;
}

describe('time item writes', () => {
  it.each([false, 0])('stores %s as the replacement when prior values are removed', (itemValue) => {
    withTimeItems([{ itemType: ITEM, itemValue: 'first', createdAt: '2026-01-01T10:00:00Z' }]);
    const result: any = tournamentEngine.addTournamentTimeItem({
      timeItem: { itemType: ITEM, itemValue },
      removePriorValues: true,
    });
    expect(result.success).toEqual(true);
    const { timeItem }: any = tournamentEngine.getTimeItem({ itemType: ITEM });
    expect(timeItem?.itemValue).toEqual(itemValue);
  });

  it('treats object values with the same fields in another order as duplicates', () => {
    withTimeItems([]);
    tournamentEngine.addTournamentTimeItem({
      timeItem: { itemType: ITEM, itemValue: { a: 1, b: 2 } },
      duplicateValues: false,
    });
    tournamentEngine.addTournamentTimeItem({
      timeItem: { itemType: ITEM, itemValue: { b: 2, a: 1 } },
      duplicateValues: false,
    });
    const items = tournamentEngine.getTournament().tournamentRecord.timeItems.filter((t: any) => t.itemType === ITEM);
    expect(items).toHaveLength(1);
  });
});

describe('time item reads', () => {
  const morning = { itemType: ITEM, itemValue: 'morning', createdAt: '2026-01-01T08:00:00Z' };
  const afternoon = { itemType: ITEM, itemValue: 'afternoon', createdAt: '2026-01-01T16:00:00Z' };

  it('agrees with the lookup on the latest value when an older entry was appended later', () => {
    const record = withTimeItems([afternoon, morning]);
    expect(getTimeItemValues({ element: record })[ITEM]).toEqual('afternoon');
    expect(tournamentEngine.getTimeItem({ itemType: ITEM }).timeItem.itemValue).toEqual('afternoon');
  });

  it.each([
    ['dated then undated', [afternoon, { itemType: ITEM, itemValue: 'undated' }]],
    ['undated then dated', [{ itemType: ITEM, itemValue: 'undated' }, afternoon]],
  ])('ranks an undated item as the oldest: %s', (_label, items) => {
    withTimeItems(items);
    expect(tournamentEngine.getTimeItem({ itemType: ITEM }).timeItem.itemValue).toEqual('afternoon');
  });

  it('returns copies of previous items', () => {
    withTimeItems([morning, afternoon]);
    const { previousItems }: any = tournamentEngine.getTimeItem({ itemType: ITEM, returnPreviousValues: true });
    previousItems[0].itemValue = 'edited';
    const stored = tournamentEngine.getTournament().tournamentRecord.timeItems.map((t: any) => t.itemValue);
    expect(stored).toContain('morning');
  });

  it('keeps the error for a malformed collection in the tournament wrapper', () => {
    const record = withTimeItems('not a list');
    const result: any = getTournamentTimeItem({ tournamentRecord: record, itemType: ITEM });
    expect(result.error).toEqual(MISSING_TIME_ITEMS);
  });
});
