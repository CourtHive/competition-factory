import { unPublishParticipants } from '@Mutate/timeItems/unPublishParticipants';
import { unPublishOrderOfPlay } from '@Mutate/timeItems/unPublishOrderOfPlay';
import { publishParticipants } from '@Mutate/timeItems/publishParticipants';
import { publishOrderOfPlay } from '@Mutate/timeItems/publishOrderOfPlay';
import mocksEngine from '@Assemblies/engines/mock';
import { getTimeItem } from '@Query/base/timeItems';
import { expect, it } from 'vitest';

// constants
import { PUBLIC, PUBLISH, STATUS } from '@Constants/timeItemConstants';

const published = (tournamentRecord, key: 'orderOfPlay' | 'participants') =>
  (getTimeItem({ element: tournamentRecord, itemType: `${PUBLISH}.${STATUS}` }).timeItem?.itemValue as any)?.[PUBLIC]?.[
    key
  ]?.published ?? false;

// the engine passes the active record as `tournamentRecord` alongside `tournamentRecords`: every record is written
it.each([
  { key: 'orderOfPlay' as const, publish: publishOrderOfPlay, unPublish: unPublishOrderOfPlay },
  { key: 'participants' as const, publish: publishParticipants, unPublish: unPublishParticipants },
])('$key publishing writes every record, whatever tournamentRecord is passed', ({ key, publish, unPublish }) => {
  const t1 = mocksEngine.generateTournamentRecord().tournamentRecord;
  const t2 = mocksEngine.generateTournamentRecord().tournamentRecord;
  const tournamentRecords = { [t1.tournamentId]: t1, [t2.tournamentId]: t2 };

  let result: any = publish({ tournamentRecords, tournamentRecord: t1 });
  expect(result.success).toEqual(true);
  expect(published(t1, key)).toEqual(true);
  expect(published(t2, key)).toEqual(true);

  result = unPublish({ tournamentRecords, tournamentRecord: t1 });
  expect(result.success).toEqual(true);
  expect(published(t1, key)).toEqual(false);
  expect(published(t2, key)).toEqual(false);
});
