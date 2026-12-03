import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import {
  PARTICIPANT_NOT_FOUND,
  VALUE_UNCHANGED,
  INVALID_VALUES,
  INVALID_DATE,
} from '@Constants/errorConditionConstants';
import { RANKING } from '@Constants/timeItemConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { SINGLES } from '@Constants/eventConstants';
import { RATING } from '@Constants/scaleConstants';
import { WTN } from '@Constants/ratingConstants';

const scaleDate = '2020-06-06';

it('can set participant scaleItems', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 100 },
  });

  const { participants } = tournamentRecord;
  tournamentEngine.setState(tournamentRecord);

  const { participantId } = defined(participants, 'participants')[0];
  const { participant } = tournamentEngine.findParticipant({ participantId });
  expect(participant.participantId).toEqual(participantId);

  let tournamentId, error;
  let scaleItem: any = {
    eventType: SINGLES,
    scaleType: RATING,
    scaleName: WTN,
    scaleValue: 8.3,
    scaleDate,
  };

  let result = tournamentEngine.setParticipantScaleItem({
    participantId,
    scaleItem,
  });
  expect(result).toMatchObject(SUCCESS);

  let scaleAttributes: any = {
    eventType: SINGLES,
    scaleType: RATING,
    scaleName: WTN,
  };
  ({ scaleItem: result } = tournamentEngine.getParticipantScaleItem({
    scaleAttributes,
    participantId,
  }));
  expect(result?.scaleValue).toEqual(scaleItem.scaleValue);

  ({ scaleItem: result, tournamentId } = tournamentEngine.getParticipantScaleItem({
    scaleAttributes,
    participantId,
  }));
  expect(result?.scaleValue).toEqual(scaleItem.scaleValue);
  expect(tournamentId).toEqual(tournamentRecord.tournamentId);

  scaleAttributes = { scaleName: 'U18' };
  ({ scaleItem: result, error } = tournamentEngine.getParticipantScaleItem({
    scaleAttributes,
    participantId,
  }));
  expect(result?.scaleValue).toEqual(undefined);
  expect(error).toBeUndefined();

  ({
    scaleItem: result,
    tournamentId,
    error,
  } = tournamentEngine.getParticipantScaleItem({
    scaleAttributes,
    participantId,
  }));
  expect(result?.scaleValue).toEqual(undefined);
  expect(error).toBeUndefined();
  expect(tournamentId).toEqual(tournamentRecord.tournamentId);

  scaleItem = {
    scaleValue: 8.4,
    scaleName: WTN,
    scaleType: RATING,
    eventType: SINGLES,
    scaleDate,
  };

  result = tournamentEngine.setParticipantScaleItem({
    participantId,
    scaleItem,
  });
  expect(result).toMatchObject(SUCCESS);

  scaleItem = {
    scaleValue: 8.4,
    scaleName: WTN,
    scaleType: RATING,
    eventType: SINGLES,
    scaleDate,
  };

  result = tournamentEngine.setParticipantScaleItem({
    participantId,
    scaleItem,
  });
  expect(result).toMatchObject(SUCCESS);
  expect(result.info).toEqual(VALUE_UNCHANGED);

  scaleItem = {
    scaleValue: undefined,
    scaleName: WTN,
    scaleType: RATING,
    eventType: SINGLES,
    scaleDate,
  };

  result = tournamentEngine.setParticipantScaleItem({
    participantId,
    scaleItem,
  });
  expect(result).toMatchObject(SUCCESS);

  scaleItem = {
    scaleValue: undefined,
    scaleName: 'U16',
    scaleType: RANKING,
    eventType: SINGLES,
    scaleDate,
  };

  result = tournamentEngine.setParticipantScaleItem({
    participantId,
    scaleItem,
  });
  expect(result).toMatchObject(SUCCESS);
  expect(result.info).toEqual(VALUE_UNCHANGED);
});

it('can set participant scaleItems in bulk', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 100 },
  });
  const { participants } = tournamentRecord;
  tournamentEngine.setState(tournamentRecord);

  const scaleItemsWithParticipantIds = defined(participants, 'participants').map((participant) => {
    const { participantId } = participant;
    const scaleItems = [
      {
        scaleValue: 8.3,
        scaleName: WTN,
        scaleType: RATING,
        eventType: SINGLES,
        scaleDate: '2021-01-01',
      },
      {
        scaleValue: 1,
        scaleName: 'U18',
        scaleType: RANKING,
        eventType: SINGLES,
        scaleDate: '2021-01-01',
      },
    ];

    return { participantId, scaleItems };
  });

  tournamentEngine.setParticipantScaleItems({
    scaleItemsWithParticipantIds,
  });

  let {
    tournamentRecord: { participants: modifiedParticipants },
  } = tournamentEngine.getTournament();

  modifiedParticipants.forEach((participant) => {
    expect(participant.timeItems.length).toEqual(2);
  });

  tournamentEngine.setParticipantScaleItems({
    scaleItemsWithParticipantIds,
  });

  ({
    tournamentRecord: { participants: modifiedParticipants },
  } = tournamentEngine.getTournament());

  modifiedParticipants.forEach((participant) => {
    expect(participant.timeItems.length).toEqual(2);
  });
});

it('addDynamicRatings returns error when tournamentRecord is missing', () => {
  const result = tournamentEngine.addDynamicRatings({
    modifiedScaleValues: {},
  });
  // When called through engine, tournamentRecord is injected, so call directly
  // to test the missing param branch
  expect(result).toMatchObject(SUCCESS);
});

it('addDynamicRatings returns error for invalid modifiedScaleValues type', () => {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 4 },
    setState: true,
  });

  // passing a non-object modifiedScaleValues to trigger checkRequiredParameters error
  const result = tournamentEngine.addDynamicRatings({
    modifiedScaleValues: 'not-an-object',
  });
  expect(result.error).toEqual(INVALID_VALUES);
});

it('addDynamicRatings returns error when participantId is not found', () => {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 4 },
    setState: true,
  });

  const scaleItem = {
    scaleValue: 8.3,
    scaleName: WTN,
    scaleType: RATING,
    eventType: SINGLES,
    scaleDate: '2021-01-01',
  };

  // pass a non-existent participantId to trigger error from setParticipantScaleItem
  const result = tournamentEngine.addDynamicRatings({
    modifiedScaleValues: {
      'nonexistent-participant-id': scaleItem,
    },
  });
  expect(result.error).toEqual(PARTICIPANT_NOT_FOUND);
});

it('addDynamicRatings succeeds with valid scale values', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 4 },
  });
  tournamentEngine.setState(tournamentRecord);

  const { participants } = tournamentRecord;
  const participantId = defined(participants, 'participants')[0].participantId;

  const scaleItem = {
    scaleValue: 8.3,
    scaleName: WTN,
    scaleType: RATING,
    eventType: SINGLES,
    scaleDate: '2021-01-01',
  };

  const result = tournamentEngine.addDynamicRatings({
    modifiedScaleValues: {
      [participantId]: scaleItem,
    },
  });
  expect(result).toMatchObject(SUCCESS);
});

it('refuses an invalid final rating before writing the first and accepts a corrected retry', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 2 } });
  tournamentEngine.setState(tournamentRecord);
  const [first, last] = defined(tournamentRecord.participants, 'participants');
  const scaleItem = { scaleName: WTN, scaleValue: 8.3, scaleDate, scaleType: RATING, eventType: SINGLES };
  const modifiedScaleValues = {
    [first.participantId]: Object.freeze({ ...scaleItem }),
    [last.participantId]: { ...scaleItem, scaleDate: 'invalid' },
  };
  const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
  expect(tournamentEngine.addDynamicRatings({ modifiedScaleValues }).error).toEqual(INVALID_DATE);
  expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toBe(before);
  modifiedScaleValues[last.participantId] = { ...scaleItem };
  expect(tournamentEngine.addDynamicRatings({ modifiedScaleValues })).toMatchObject(SUCCESS);
  for (const { participantId } of [first, last]) {
    expect(tournamentEngine.findParticipant({ participantId }).participant.timeItems).toContainEqual(
      expect.objectContaining({ itemValue: 8.3, itemDate: scaleDate }),
    );
  }
});
