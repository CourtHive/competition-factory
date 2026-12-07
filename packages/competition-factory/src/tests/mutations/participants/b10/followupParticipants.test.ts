import { planPairParticipant } from '@Mutate/participants/planPairParticipant';
import { indexParticipants } from '@Mutate/participants/participantsIndex';
import { handleCaughtError } from '@Global/state/globalState';
import { useEngineCatch } from '@Tests/testHarness/engineCatch';
import matchUpEngine from '@Assemblies/engines/matchUp';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INDIVIDUAL, PAIR, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { DOUBLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { penaltyConstants } from '@Constants/penaltyConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import {
  INVALID_PARTICIPANT_TYPE,
  INVALID_VALUES,
  MISSING_PARTICIPANT_ROLE,
  PARTICIPANT_NOT_FOUND,
  PENALTY_NOT_FOUND,
} from '@Constants/errorConditionConstants';

const { BALL_ABUSE } = penaltyConstants;

function individualsTournament(participantsCount = 6) {
  const result: any = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount },
    setState: true,
  });
  expect(result.success).toEqual(true);
  return tournamentEngine
    .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
    .participants.map((participant: any) => participant.participantId);
}

const allParticipants = () => tournamentEngine.getTournament().tournamentRecord.participants ?? [];
const pairsOf = (a: string, b: string) =>
  allParticipants().filter(
    (participant: any) =>
      participant.participantType === PAIR &&
      participant.individualParticipantIds.length === 2 &&
      participant.individualParticipantIds.includes(a) &&
      participant.individualParticipantIds.includes(b),
  );
const pairParticipant = (individualParticipantIds: string[]) => ({
  participantRole: COMPETITOR,
  individualParticipantIds,
  participantType: PAIR,
});

describe('a pair is the same pair whichever order its individuals are given in', () => {
  it('addParticipant returns the existing pair for the reversed order', () => {
    const [a, b] = individualsTournament(4);
    let result: any = tournamentEngine.addParticipant({
      participant: pairParticipant([a, b]),
      returnParticipant: true,
    });
    expect(result.success).toEqual(true);
    const pairId = result.participant.participantId;

    result = tournamentEngine.addParticipant({ participant: pairParticipant([b, a]), returnParticipant: true });
    expect(result.success).toEqual(true);
    expect(result.existingParticipant).toEqual(true);
    expect(result.participant.participantId).toEqual(pairId);
    expect(pairsOf(a, b).length).toEqual(1);

    result = tournamentEngine.addParticipant({ participant: pairParticipant([a, b]) });
    expect(result.existingParticipant).toEqual(true);
    expect(pairsOf(a, b).length).toEqual(1);
  });

  it('addParticipants adds one pair for both orders, within a call and across calls', () => {
    const [a, b, c, d] = individualsTournament(4);
    let result: any = tournamentEngine.addParticipants({
      participants: [pairParticipant([a, b]), pairParticipant([b, a])],
    });
    expect(result.success).toEqual(true);
    expect(result.addedCount).toEqual(1);
    expect(pairsOf(a, b).length).toEqual(1);

    result = tournamentEngine.addParticipants({ participants: [pairParticipant([d, c])] });
    expect(result.addedCount).toEqual(1);
    result = tournamentEngine.addParticipants({ participants: [pairParticipant([c, d])] });
    expect(result.success).toEqual(true);
    expect(result.addedCount).toEqual(0);
    expect(pairsOf(c, d).length).toEqual(1);
  });

  it('addPersons pairs two persons once, whichever side names the pairing and in either order', () => {
    individualsTournament(0);
    let result: any = tournamentEngine.addPersons({
      persons: [
        { personId: 'p1', standardGivenName: 'One', standardFamilyName: 'Person', pairedPersons: [{ personId: 'p2' }] },
        { personId: 'p2', standardGivenName: 'Two', standardFamilyName: 'Person', pairedPersons: [{ personId: 'p1' }] },
      ],
    });
    expect(result.success).toEqual(true);
    const idOf = (personId: string) =>
      allParticipants().find((participant: any) => participant.person?.personId === personId).participantId;
    const [a, b] = [idOf('p1'), idOf('p2')];
    expect(pairsOf(a, b).length).toEqual(1);

    result = tournamentEngine.addPersons({ persons: [{ personId: 'p2', pairedPersons: [{ personId: 'p1' }] }] });
    expect(result.success).toEqual(true);
    expect(pairsOf(a, b).length).toEqual(1);
  });

  it('planPairParticipant finds the existing pair in either order, with and without an index', () => {
    const [a, b] = individualsTournament(4);
    tournamentEngine.addParticipant({ participant: pairParticipant([a, b]) });
    const tournamentParticipants = allParticipants();
    const existing = pairsOf(a, b)[0];
    for (const individualParticipantIds of [
      [a, b],
      [b, a],
    ]) {
      for (const participantsIndex of [undefined, indexParticipants(tournamentParticipants)]) {
        const plan: any = planPairParticipant({
          participant: { individualParticipantIds },
          tournamentParticipants,
          participantsIndex,
        });
        expect(plan.existing.participantId).toEqual(existing.participantId);
      }
    }
  });

  it('addEventEntryPairs reuses an existing pair given in reverse order and adds one pair for both orders', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventType: DOUBLES_EVENT }],
      participantsProfile: { participantsCount: 8 },
      setState: true,
    });
    const eventId = result.eventIds[0];
    const [a, b, c, d] = tournamentEngine
      .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
      .participants.map((participant: any) => participant.participantId);
    tournamentEngine.addParticipant({ participant: pairParticipant([a, b]) });
    const existingId = pairsOf(a, b)[0].participantId;

    let entryResult: any = tournamentEngine.addEventEntryPairs({ eventId, participantIdPairs: [[b, a]] });
    expect(entryResult.success).toEqual(true);
    expect(entryResult.newParticipantIds).toEqual([]);
    expect(pairsOf(a, b).map((pair: any) => pair.participantId)).toEqual([existingId]);

    entryResult = tournamentEngine.addEventEntryPairs({
      participantIdPairs: [
        [c, d],
        [d, c],
      ],
      eventId,
    });
    expect(entryResult.success).toEqual(true);
    expect(pairsOf(c, d).length).toEqual(1);
    expect(entryResult.newParticipantIds).toEqual([pairsOf(c, d)[0].participantId]);
  });
});

describe('an unknown participant in a lookup is PARTICIPANT_NOT_FOUND', () => {
  it('assignTieMatchUpParticipantId refuses a teamParticipantId that is not in the record', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, eventType: TEAM_EVENT }],
      setState: true,
    });
    const drawId = result.drawIds[0];
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    const tieMatchUp = matchUps.find(
      (matchUp: any) => matchUp.matchUpType !== 'TEAM' && matchUp.collectionId && matchUp.roundNumber === 1,
    );
    const dualMatchUp = matchUps.find((matchUp: any) => matchUp.matchUpId === tieMatchUp.matchUpTieId);
    const teamId = dualMatchUp.sides[0].participantId;
    const team = allParticipants().find((participant: any) => participant.participantId === teamId);
    const individualId = team.individualParticipantIds[0];

    const assignResult: any = tournamentEngine.assignTieMatchUpParticipantId({
      tieMatchUpId: tieMatchUp.matchUpId,
      teamParticipantId: 'no-such-team',
      participantId: individualId,
      drawId,
    });
    expect(assignResult.error).toEqual(PARTICIPANT_NOT_FOUND);
    expect(TEAM_PARTICIPANT).toEqual(team.participantType);
  });
});

describe('addPersons', () => {
  it('refuses a null or non-object person before adding anyone', () => {
    for (const element of [null, 'x', 3, ['y']]) {
      individualsTournament(0);
      const result: any = tournamentEngine.addPersons({
        persons: [{ standardGivenName: 'Valid', standardFamilyName: 'Person' }, element],
      });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(allParticipants().length).toEqual(0);
    }
  });
});

describe('addParticipants', () => {
  it('never writes onto the caller participant objects, and still reports the minted ids', () => {
    individualsTournament(0);
    const participant: any = {
      person: { standardGivenName: '  Given ', standardFamilyName: 'Family', sex: 'M' },
      participantName: 'Given  Family',
      participantType: INDIVIDUAL,
      participantRole: COMPETITOR,
    };
    const snapshot = structuredClone(participant);
    const result: any = tournamentEngine.addParticipants({ participants: [participant], returnParticipants: true });
    expect(result.success).toEqual(true);
    expect(participant).toEqual(snapshot);
    const mintedId = result.participants[0].participantId;
    expect(typeof mintedId).toEqual('string');
    expect(allParticipants().map((p: any) => p.participantId)).toEqual([mintedId]);
  });
});

describe('createTeamsFromParticipantAttributes', () => {
  it('moves an individual whose grouping value changed to the team for the new value only', () => {
    const ids = individualsTournament(6);
    const setValues = (values: string[]) => {
      const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
      for (const participant of tournamentRecord.participants) {
        const index = ids.indexOf(participant.participantId);
        if (index >= 0) participant.person.nationalityCode = values[index];
      }
      tournamentEngine.setState(tournamentRecord);
    };
    setValues(['AAA', 'AAA', 'AAA', 'BBB', 'BBB', 'BBB']);
    let result: any = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'nationalityCode' });
    expect(result.success).toEqual(true);

    setValues(['AAA', 'AAA', 'BBB', 'BBB', '', 'CCC']);
    result = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'nationalityCode' });
    expect(result.success).toEqual(true);

    const teams = allParticipants().filter((participant: any) => participant.participantType === TEAM_PARTICIPANT);
    const teamsOf = (participantId: string) =>
      teams.filter((team: any) => team.individualParticipantIds.includes(participantId)).map((t) => t.participantName);
    expect(teamsOf(ids[0])).toEqual(['AAA']);
    expect(teamsOf(ids[2])).toEqual(['BBB']);
    expect(teamsOf(ids[3])).toEqual(['BBB']);
    expect(teamsOf(ids[4])).toEqual([]);
    expect(teamsOf(ids[5])).toEqual(['CCC']);
  });
});

describe('mergeParticipants', () => {
  it('refuses a new participant that has only a participantId', () => {
    individualsTournament(2);
    const before = allParticipants().length;
    for (const [participant, error] of [
      [{ participantId: 'bare' }, INVALID_PARTICIPANT_TYPE],
      [{ participantId: 'noRole', participantType: INDIVIDUAL }, MISSING_PARTICIPANT_ROLE],
      [{ participantType: INDIVIDUAL, participantRole: COMPETITOR }, INVALID_VALUES],
    ]) {
      const result: any = tournamentEngine.mergeParticipants({ participants: [participant] });
      expect(result.error).toEqual(error);
      expect(allParticipants().length).toEqual(before);
    }
  });

  it('still merges a partial participant into an existing one', () => {
    const [a] = individualsTournament(2);
    const result: any = tournamentEngine.mergeParticipants({
      participants: [{ participantId: a, participantOtherName: 'Merged' }],
    });
    expect(result.success).toEqual(true);
    expect(result.modifiedParticipantsCount).toEqual(1);
    expect(tournamentEngine.findParticipant({ participantId: a }).participant.participantOtherName).toEqual('Merged');
  });
});

describe('removePenalty', () => {
  it('refuses an unknown penaltyId and writes no empty penalties', () => {
    individualsTournament(4);
    const result: any = tournamentEngine.removePenalty({ penaltyId: 'no-such-penalty' });
    expect(result.error).toEqual(PENALTY_NOT_FOUND);
    expect(allParticipants().some((participant: any) => 'penalties' in participant)).toEqual(false);
  });

  it('removes a known penalty without writing penalties onto participants that had none', () => {
    const [a] = individualsTournament(4);
    let result: any = tournamentEngine.addPenalty({
      participantIds: [a],
      penaltyType: BALL_ABUSE,
      createdAt: new Date().toISOString(),
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.removePenalty({ penaltyId: result.penaltyId });
    expect(result.success).toEqual(true);
    const withPenalties = allParticipants().filter((participant: any) => 'penalties' in participant);
    expect(withPenalties.map((participant: any) => participant.participantId)).toEqual([a]);
    expect(withPenalties[0].penalties).toEqual([]);
  });
});

describe('handleCaughtError', () => {
  it('surfaces the original error when the method was called without params', () => {
    // the test provider may rethrow what it is handed: either way it must be the method's own error
    let surfaced: any;
    try {
      surfaced = handleCaughtError({ methodName: 'thrower', params: undefined, err: new Error('original') })?.error;
    } catch (err: any) {
      surfaced = err.message;
    }
    expect(surfaced).toEqual('original');
  });
});

describe('addEventEntryPairs uuids', () => {
  it('takes the new pair ids from a copy of the caller uuids', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventType: DOUBLES_EVENT }],
      participantsProfile: { participantsCount: 8 },
      setState: true,
    });
    const [a, b] = tournamentEngine
      .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
      .participants.map((participant: any) => participant.participantId);
    const uuids = ['first-uuid', 'last-uuid'];
    const entryResult: any = tournamentEngine.addEventEntryPairs({
      eventId: result.eventIds[0],
      participantIdPairs: [[a, b]],
      uuids,
    });
    expect(entryResult.success).toEqual(true);
    expect(entryResult.newParticipantIds).toEqual(['last-uuid']);
    expect(uuids).toEqual(['first-uuid', 'last-uuid']);
  });
});

describe('addParticipant input', () => {
  it('stores and returns a copy, leaving the caller participant untouched', () => {
    individualsTournament(0);
    const participant: any = {
      person: { standardGivenName: '  Given ', standardFamilyName: 'Family', sex: 'M' },
      participantName: 'Given  Family',
      participantType: INDIVIDUAL,
      participantRole: COMPETITOR,
    };
    const snapshot = structuredClone(participant);
    const result: any = tournamentEngine.addParticipant({ participant, returnParticipant: true });
    expect(result.success).toEqual(true);
    expect(participant).toEqual(snapshot);
    const { participantId } = result.participant;
    expect(typeof participantId).toEqual('string');
    expect(result.participant.participantName).toEqual('Given Family');

    participant.participantName = 'Changed Afterwards';
    expect(tournamentEngine.findParticipant({ participantId }).participant.participantName).toEqual('Given Family');
  });
});

describe('mergeParticipants input', () => {
  it('stores copies, leaving the caller participants untouched', () => {
    individualsTournament(0);
    const participant: any = {
      person: { standardGivenName: 'Given', standardFamilyName: 'Family', sex: 'M' },
      participantName: 'Given Family',
      participantType: INDIVIDUAL,
      participantRole: COMPETITOR,
      participantId: 'merged',
    };
    const snapshot = structuredClone(participant);
    const result: any = tournamentEngine.mergeParticipants({ participants: [participant] });
    expect(result.success).toEqual(true);
    expect(participant).toEqual(snapshot);

    participant.participantName = 'Changed Afterwards';
    const stored = tournamentEngine.findParticipant({ participantId: 'merged' }).participant;
    expect(stored.participantName).toEqual('Given Family');
  });
});

describe('scaledTeamAssignment teamParticipantIds', () => {
  it('refuses an undefined or non-string team id before writing', () => {
    const [a, b] = individualsTournament(4);
    const added: any = tournamentEngine.addParticipants({
      participants: [
        {
          participantType: TEAM_PARTICIPANT,
          participantRole: COMPETITOR,
          participantName: 'T',
          individualParticipantIds: [a],
        },
      ],
      returnParticipants: true,
    });
    const teamId = added.participants[0].participantId;
    for (const badId of [undefined, null, 3, '']) {
      const result: any = tournamentEngine.scaledTeamAssignment({
        scaledParticipants: [{ participantId: b, scaleValue: 1 }],
        teamParticipantIds: [teamId, badId],
      });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(tournamentEngine.findParticipant({ participantId: teamId }).participant.individualParticipantIds).toEqual([
        a,
      ]);
    }
  });
});

describe('matchUpEngine caught errors', () => {
  useEngineCatch();
  it('returns the caught error of a method that throws', () => {
    const result: any = matchUpEngine.generateScoreString({ sets: 5 } as any);
    expect(result?.error).toBeDefined();
  });
});
