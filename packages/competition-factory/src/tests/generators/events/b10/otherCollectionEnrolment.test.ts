import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { OTHER } from '@Constants/genderConstants';

it('an OTHER collection enrols the team members whose sex is OTHER', () => {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 0 },
    drawProfiles: [
      {
        tieFormat: resolveTieFormat(tieFormatConstants.USTA_GOLD_TEAM_CHALLENGE),
        eventType: TEAM_EVENT,
        generate: false,
        addEvent: false,
        drawSize: 4,
      },
    ],
    setState: true,
  });
  const team = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM_PARTICIPANT] } })
    .participants[0];
  const otherIds = team.individualParticipantIds.slice(0, 2);
  const { tournamentRecord } = tournamentEngine.getTournament();
  for (const participant of tournamentRecord.participants) {
    if (otherIds.includes(participant.participantId)) participant.person.sex = OTHER;
  }
  tournamentEngine.setState(tournamentRecord);

  const tieFormat = {
    winCriteria: { valueGoal: 1 },
    collectionDefinitions: [
      {
        collectionId: 'o',
        collectionName: 'Open other',
        matchUpType: 'SINGLES',
        gender: OTHER,
        matchUpCount: 1,
        matchUpValue: 1,
      },
    ],
  };
  const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat, addEntriesFromTeams: true });
  expect(result.success).toEqual(true);
  const enteredIds = (result.events[0].entries ?? []).map(({ participantId }) => participantId).sort();
  expect(enteredIds).toEqual([...otherIds].sort());
});
