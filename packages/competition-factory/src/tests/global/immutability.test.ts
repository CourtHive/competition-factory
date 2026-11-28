import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { defined } from '@Tests/helpers/defined';
import tournamentEngine from '@Engines/syncEngine';
import { dateStringDaysChange } from '@Tools/dateTime';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, test } from 'vitest';

// constants
import { FACTORY } from '@Constants/extensionConstants';

test('setting deepCopy option to false will allow source objects to be modified', async () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord();
  const startDate = defined(tournamentRecord.startDate, 'startDate');
  const endDate = defined(tournamentRecord.endDate, 'endDate');

  expect(tournamentRecord.extensions).toBeUndefined();
  tournamentEngine.setState(tournamentRecord, false);

  const newStartDate = dateStringDaysChange(startDate, 1);
  let result = tournamentEngine.setTournamentStartDate({
    startDate: newStartDate,
  });
  expect(result.success).toEqual(true);

  let tournament = tournamentEngine.getTournament().tournamentRecord;
  // FACTORY stamp is first-class `factory` in NATIVE, a legacy extension in LEGACY
  expect(firstClassOrExtension({ element: tournament, attribute: 'factory', name: FACTORY })).not.toBeUndefined();
  const factoryTimeStamp = firstClassOrExtension({
    element: tournament,
    attribute: 'factory',
    name: FACTORY,
  }).timeStamp;

  const { tournamentInfo } = tournamentEngine.getTournamentInfo();
  expect(tournamentInfo.startDate).toEqual(newStartDate);
  expect(tournamentRecord.startDate).toEqual(newStartDate);
  expect(startDate).not.toEqual(newStartDate);

  const dates = tournamentEngine.getCompetitionDateRange();
  expect(dates.endDate).toEqual(endDate);

  expect(firstClassOrExtension({ element: tournamentRecord, attribute: 'factory', name: FACTORY })).not.toBeUndefined();

  result = tournamentEngine.devContext(true).addExtension({
    extension: { name: 'test', value: 'test' },
    discover: true,
  });
  expect(result.success).toEqual(true);

  const extensionNames = new Set(defined(tournamentRecord.extensions, 'extensions').map(({ name }) => name));
  expect(extensionNames.has('test')).toEqual(true);
  expect(firstClassOrExtension({ element: tournamentRecord, attribute: 'factory', name: FACTORY })).toBeDefined();

  tournament = tournamentEngine.getTournament().tournamentRecord;
  let latestFactoryTimeStamp = firstClassOrExtension({
    element: tournament,
    attribute: 'factory',
    name: FACTORY,
  }).timeStamp;
  // a root extension is a modification of the record (and announced), so it is stamped like any other
  expect(latestFactoryTimeStamp).toBeGreaterThanOrEqual(factoryTimeStamp);

  // awaited, so the assertions below run inside this test: a bare setTimeout fired after the test had ended, where a
  // failure surfaced as an unhandled error in whichever file was running then, or not at all
  await new Promise((resolve) => setTimeout(resolve, 5));
  const nextStartDate = dateStringDaysChange(startDate, 1);
  result = tournamentEngine.setTournamentStartDate({
    startDate: nextStartDate,
  });
  expect(result.success).toEqual(true);

  tournament = tournamentEngine.getTournament().tournamentRecord;
  latestFactoryTimeStamp = firstClassOrExtension({
    element: tournament,
    attribute: 'factory',
    name: FACTORY,
  }).timeStamp;
  expect(factoryTimeStamp).not.toEqual(latestFactoryTimeStamp);
});
