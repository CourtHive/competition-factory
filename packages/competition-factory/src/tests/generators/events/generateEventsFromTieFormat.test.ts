import { generateEventsFromTieFormat } from '@Generators/events/generateEventsFromTieFormat';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { deepCopyEnabled, setDeepCopy } from '@Global/state/globalState';
import { namedTieFormat } from '@Tests/testHarness/namedTieFormat';
import { addGeneratedEvents } from '@Mutate/events/addEvent';
import type { Tournament } from '@Types/tournamentTypes';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

// Constants
import { ALTERNATE, UNGROUPED } from '@Constants/entryStatusConstants';
import { SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { FEMALE, MALE, MIXED } from '@Constants/genderConstants';

const { USTA_GOLD_TEAM_CHALLENGE } = tieFormatConstants;

it('can generate singles/doubles events from tieFormats', () => {
  const drawSize = 8;
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 0 }, // required to force generation of tieFormat-specific participants
    drawProfiles: [
      {
        generate: false,
        addEvent: false,
        eventType: TEAM_EVENT,
        drawSize,
        tieFormat: resolveTieFormat(USTA_GOLD_TEAM_CHALLENGE),
      },
    ],
    setState: true,
  });

  let events = tournamentEngine.getEvents().events;
  expect(events.length).toBe(0);

  const teamParticipants = tournamentEngine.getParticipants({
    participantFilters: { participantTypes: [TEAM_PARTICIPANT] },
    withIndividualParticipants: true,
  }).participants;
  expect(teamParticipants.length).toBe(drawSize);
  teamParticipants.forEach((teamParticipant) => {
    expect(teamParticipant.individualParticipantIds.length).toEqual(8);
    const genders = teamParticipant.individualParticipants.map((p) => p.person?.sex);
    expect(genders).toEqual([FEMALE, FEMALE, FEMALE, FEMALE, MALE, MALE, MALE, MALE]);
  });

  let result = tournamentEngine.generateEventsFromTieFormat();
  expect(result.error).toEqual(INVALID_VALUES);

  result = tournamentEngine.generateEventsFromTieFormat({ tieFormat: {} });
  expect(result.error).toEqual(INVALID_VALUES);

  const tieFormat = namedTieFormat(USTA_GOLD_TEAM_CHALLENGE);

  const entryStatus = ALTERNATE;
  result = tournamentEngine.generateEventsFromTieFormat({
    addEntriesFromTeams: true,
    entryStatus,
    tieFormat,
  });
  expect(result.events.length).toBe(5);
  expect(result.success).toBe(true);
  for (const event of result.events) {
    if (event.gender === MIXED) {
      // 64 entries because 8 teams with 8 individualParticipants each = 64, all INDIVIDUALS are UNGROUPED
      expect(event.entries.length).toBe(64);
    } else {
      // 32 entries in SINGLES because 8 teams with 4 gendered individualParticipants each = 32
      // 32 entries in DOUBLES because 8 teams with 4 gendered individualParticipants each = 32, all INDIVIDUALS are UNGROUPED
      expect(event.entries.length).toBe(32);
    }

    if (event.eventType === SINGLES_EVENT) {
      expect(event.entries.every((entry) => entry.entryStatus === entryStatus)).toBe(true);
    } else {
      expect(event.entries.every((entry) => entry.entryStatus === UNGROUPED)).toBe(true);
    }
  }

  events = tournamentEngine.getEvents().events;
  expect(events.length).toBe(0);

  for (const addEvents of [true, false]) {
    expect(tournamentEngine.generateEventsFromTieFormat({ tieFormat, addEvents }).error).toEqual(INVALID_VALUES);
  }
  const generated = result.events;
  expect(new Set(generated.map(({ eventId }) => eventId)).size).toBe(5);
  const duplicate = [...generated, generated[0]];
  expect(tournamentEngine.addGeneratedEvents({ events: duplicate }).error).toBeDefined();
  expect(tournamentEngine.getEvents().events).toHaveLength(0);
  expect(tournamentEngine.addGeneratedEvents({ events: generated }).success).toBe(true);
  expect(tournamentEngine.getEvents().events[0].entries).toEqual(generated[0].entries);

  events = tournamentEngine.getEvents().events;
  expect(events.length).toBe(5);
});

it('refuses a tieFormatName without a tieFormat: the factory resolves no names', () => {
  mocksEngine.generateTournamentRecord({ setState: true });
  const eventsBefore = tournamentEngine.getEvents().events.length;

  for (const tieFormatName of [USTA_GOLD_TEAM_CHALLENGE, 'NOT_A_TIE_FORMAT']) {
    const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormatName } as any);
    expect(result.error).toEqual(INVALID_VALUES);
  }
  expect(tournamentEngine.getEvents().events.length).toEqual(eventsBefore);
});

it('keeps a preview and its stored copy independent under shallow projection settings', () => {
  const tournamentRecord: Tournament = { tournamentId: 'event-ownership' };
  const tieFormat = namedTieFormat(USTA_GOLD_TEAM_CHALLENGE);
  const collection = defined(tieFormat.collectionDefinitions?.[0]);
  const extensions = [{ name: 'eligibility', value: 'original' }];
  collection.category = { extensions };
  const before = deepCopyEnabled();
  try {
    setDeepCopy(true, { threshold: 1 });
    const generated = defined(generateEventsFromTieFormat({ tournamentRecord, tieFormat }).events);
    const preview = defined(generated[0].category?.extensions?.[0]);
    expect(preview).not.toBe(extensions[0]);
    expect(addGeneratedEvents({ tournamentRecord, events: generated }).success).toBe(true);
    preview.value = 'edited preview';
    expect(extensions[0].value).toBe('original');
    expect(tournamentRecord.events?.[0].category?.extensions?.[0].value).toBe('original');
  } finally {
    setDeepCopy(before.enabled, { threshold: before.threshold });
  }
});
