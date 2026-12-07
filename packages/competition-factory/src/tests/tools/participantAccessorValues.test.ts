import { getAccessorValue } from '@Tools/getAccessorValue';
import { defined } from '@Tests/helpers/defined';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test } from 'vitest';

// constants
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import { MALE } from '@Constants/genderConstants';
import { WTN } from '@Constants/ratingConstants';

test('accessorValues can target person.sex when participantType: PAIR', () => {
  const drawProfiles = [
    {
      category: { ratingType: WTN, ratingMin: 8, ratingMax: 12 },
      eventName: `WTN 8-12 DOUBLES`,
      eventType: DOUBLES,
      drawSize: 32,
      gender: MALE,
    },
    {
      category: { ratingType: WTN, ratingMin: 8, ratingMax: 12 },
      eventName: `WTN 8-12 SINGLES`,
      eventType: SINGLES,
      drawSize: 32,
      gender: MALE,
    },
  ];
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles,
  });
  tournamentEngine.setState(tournamentRecord);

  const participantWithTimeItems: any = defined(tournamentRecord.participants, 'participants').find(
    (participant) => participant.participantType === INDIVIDUAL && participant.timeItems?.length,
  );
  expect(defined(participantWithTimeItems, 'participantWithTimeItems').ratings).toBeUndefined();

  const { participants } = tournamentEngine.getParticipants({
    withIndividualParticipants: true,
    convertExtensions: true,
    withScaleValues: true,
  });

  const ratedParticipant = participants.find(
    (p) => p.participantType === PAIR && p.individualParticipants && p.individualParticipants[0].timeItems,
  );
  for (const participant of ratedParticipant.individualParticipants) {
    expect(Object.keys(participant.ratings)).not.toBeUndefined();
  }

  let targetParticipant = participants.find(
    (participant) =>
      participant.participantId === defined(participantWithTimeItems, 'participantWithTimeItems').participantId,
  );
  expect(Object.keys(targetParticipant.ratings)).not.toBeUndefined();

  // participants[0] is an INDIVIDUAL: it has no individualParticipants, so the path finds nothing (the root
  // person.sex is not read in place of the missing intermediate key)
  expect(participants[0].participantType).toEqual(INDIVIDUAL);
  const { value, values } = getAccessorValue({
    element: participants[0],
    accessor: 'individualParticipants.person.sex',
  });
  expect(value).toBeUndefined();
  expect(values).toBeUndefined();

  const pairResult = getAccessorValue({
    element: ratedParticipant,
    accessor: 'individualParticipants.person.sex',
  });
  expect(pairResult.value).toEqual(MALE);
  expect(pairResult.values).toEqual([MALE]);

  const state = tournamentEngine.getTournament();
  targetParticipant = state.tournamentRecord.participants.find(
    (participant) =>
      participant.participantId === defined(participantWithTimeItems, 'participantWithTimeItems').participantId,
  );
  expect(targetParticipant.ratings).toBeUndefined();
});
