import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_GENDER } from '@Constants/errorConditionConstants';
import { DOUBLES_MATCHUP, SINGLES_MATCHUP, TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { ANY, FEMALE, MALE, MIXED, OTHER } from '@Constants/genderConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

const FORMAT = 'SET1A-S:T10';
const collection = (collectionId: string, matchUpType: string, matchUpCount: number, gender?: string) => ({
  category: { categoryName: collectionId },
  matchUpFormat: FORMAT,
  collectionName: collectionId,
  scoreValue: 1,
  collectionId,
  matchUpCount,
  matchUpType,
  gender,
});

function teamTournament({ drawSize = 4, collectionDefinitions }: { drawSize?: number; collectionDefinitions?: any[] }) {
  const tieFormat = collectionDefinitions
    ? { tieFormatName: 'B44', winCriteria: { aggregateValue: true }, collectionDefinitions }
    : undefined;
  const result: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize, eventType: TEAM_EVENT, ...(tieFormat && { tieFormat }) }],
    setState: true,
  });
  expect(result.success).toEqual(true);
  return { drawId: result.drawIds[0], eventId: result.eventIds[0] };
}

function rewriteRecord(change: (tournamentRecord: any) => void) {
  const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
  change(tournamentRecord);
  const result: any = tournamentEngine.setState(tournamentRecord);
  expect(result.success).toEqual(true);
}

describe('generateLineUps', () => {
  it('reads an entry without a status as a direct acceptance', () => {
    const { drawId } = teamTournament({});
    rewriteRecord((tournamentRecord) => {
      const event = tournamentRecord.events[0];
      for (const entry of [...event.entries, ...event.drawDefinitions[0].entries]) delete entry.entryStatus;
    });

    const result: any = tournamentEngine.generateLineUps({ drawId, useDefaultEventRanking: true });
    expect(result.success).toEqual(true);
    expect(Object.keys(result.lineUps).length).toEqual(4);
    for (const lineUp of Object.values(result.lineUps) as any[]) expect(lineUp.length).toBeGreaterThan(0);
  });

  it('fills a MALE collection from a roster whose sex is the short code M', () => {
    const { drawId } = teamTournament({
      collectionDefinitions: [collection('ms', SINGLES_MATCHUP, 2, MALE)],
    });
    rewriteRecord((tournamentRecord) => {
      for (const participant of tournamentRecord.participants) {
        if (participant.participantType === INDIVIDUAL) participant.person.sex = 'M';
      }
    });

    const result: any = tournamentEngine.generateLineUps({ drawId, useDefaultEventRanking: true });
    expect(result.success).toEqual(true);
    const lineUps = Object.values(result.lineUps) as any[];
    expect(lineUps.length).toEqual(4);
    for (const lineUp of lineUps) expect(lineUp.length).toEqual(2);
  });

  it('does not place a roster member whose sex is unrecognised in a MALE collection', () => {
    const { drawId } = teamTournament({
      collectionDefinitions: [collection('ms', SINGLES_MATCHUP, 1, MALE)],
    });
    rewriteRecord((tournamentRecord) => {
      for (const participant of tournamentRecord.participants) {
        if (participant.participantType === INDIVIDUAL) participant.person.sex = 'MAN';
      }
    });

    const result: any = tournamentEngine.generateLineUps({ drawId, useDefaultEventRanking: true });
    expect(result.success).toEqual(true);
    for (const lineUp of Object.values(result.lineUps) as any[]) expect(lineUp).toEqual([]);
  });

  const setCollectionGender = (gender: string) =>
    rewriteRecord((tournamentRecord) => {
      const event = tournamentRecord.events[0];
      for (const tieFormat of [event.tieFormat, event.drawDefinitions[0].tieFormat]) {
        for (const definition of tieFormat?.collectionDefinitions ?? []) definition.gender = gender;
      }
    });

  it('refuses a collection gender outside the gender vocabulary rather than reading it as open', () => {
    const { drawId } = teamTournament({
      collectionDefinitions: [collection('ms', SINGLES_MATCHUP, 1, MALE)],
    });
    setCollectionGender('NOT_A_GENDER');

    const result: any = tournamentEngine.generateLineUps({ drawId, useDefaultEventRanking: true });
    expect(result.error).toEqual(INVALID_GENDER);
    expect(result.lineUps).toBeUndefined();
  });

  it('still fills collections of every recognised gender, short codes included', () => {
    for (const gender of [MALE, 'M', ANY, 'A', OTHER, 'O']) {
      const { drawId } = teamTournament({
        collectionDefinitions: [collection('s', SINGLES_MATCHUP, 1, MALE)],
      });
      rewriteRecord((tournamentRecord) => {
        for (const participant of tournamentRecord.participants) {
          if (participant.participantType === INDIVIDUAL) participant.person.sex = MALE;
        }
      });
      setCollectionGender(gender);
      const result: any = tournamentEngine.generateLineUps({ drawId, useDefaultEventRanking: true });
      expect(result.success, gender).toEqual(true);
      for (const lineUp of Object.values(result.lineUps) as any[]) expect(lineUp.length, gender).toEqual(1);
    }
    for (const gender of [MIXED, 'X']) {
      const { drawId } = teamTournament({ collectionDefinitions: [collection('x', DOUBLES_MATCHUP, 1, MIXED)] });
      setCollectionGender(gender);
      const result: any = tournamentEngine.generateLineUps({ drawId, useDefaultEventRanking: true });
      expect(result.success, gender).toEqual(true);
      for (const lineUp of Object.values(result.lineUps) as any[]) expect(lineUp.length, gender).toEqual(2);
    }
  });
});

describe('generateEventsFromTieFormat', () => {
  const teamMemberIds = () => {
    const { participants } = tournamentEngine.getParticipants({ participantFilters: { participantTypes: ['TEAM'] } });
    return participants.flatMap((team: any) => team.individualParticipantIds);
  };
  const entryCounts = (collectionDefinitions: any[]) => {
    const tieFormat = { tieFormatName: 'B44', winCriteria: { aggregateValue: true }, collectionDefinitions };
    const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat, addEntriesFromTeams: true });
    expect(result.success).toEqual(true);
    return Object.fromEntries(result.events.map((event: any) => [event.eventName, event.entries?.length ?? 0]));
  };

  it('enrols every team member in an ANY or an unclassified singles event', () => {
    teamTournament({ collectionDefinitions: [collection('ms', SINGLES_MATCHUP, 2, MALE)] });
    rewriteRecord((tournamentRecord) => {
      const individuals = tournamentRecord.participants.filter((p: any) => p.participantType === INDIVIDUAL);
      individuals.forEach((participant: any, i: number) => {
        if (i % 3 === 0) participant.person.sex = MALE;
        else if (i % 3 === 1) participant.person.sex = FEMALE;
        else delete participant.person.sex;
      });
    });
    const memberCount = new Set(teamMemberIds()).size;
    expect(memberCount).toBeGreaterThan(0);

    const counts = entryCounts([
      collection('any', SINGLES_MATCHUP, 1, ANY),
      collection('open', SINGLES_MATCHUP, 1),
      collection('men', SINGLES_MATCHUP, 1, MALE),
    ]);
    expect(counts.any).toEqual(memberCount);
    expect(counts.open).toEqual(memberCount);
    expect(counts.men).toBeGreaterThan(0);
    expect(counts.men).toBeLessThan(memberCount);
  });

  it('refuses a collection gender outside the gender vocabulary rather than enrolling nobody', () => {
    teamTournament({ collectionDefinitions: [collection('ms', SINGLES_MATCHUP, 2, MALE)] });
    const tieFormat = {
      tieFormatName: 'B44',
      winCriteria: { aggregateValue: true },
      collectionDefinitions: [collection('odd', SINGLES_MATCHUP, 1, 'NOT_A_GENDER')],
    };
    const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat, addEntriesFromTeams: true });
    expect(result.error).toEqual(INVALID_GENDER);
  });

  it('refuses a collection gender outside the gender vocabulary without addEntriesFromTeams', () => {
    teamTournament({ collectionDefinitions: [collection('ms', SINGLES_MATCHUP, 2, MALE)] });
    const tieFormat = {
      tieFormatName: 'B44',
      winCriteria: { aggregateValue: true },
      collectionDefinitions: [collection('odd', SINGLES_MATCHUP, 1, 'NOT_A_GENDER')],
    };
    const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat });
    expect(result.error).toEqual(INVALID_GENDER);
    expect(result.events).toBeUndefined();
  });

  it('accepts every recognised collection gender, short codes included, with and without entries', () => {
    teamTournament({ collectionDefinitions: [collection('ms', SINGLES_MATCHUP, 2, MALE)] });
    const genders = [MALE, FEMALE, MIXED, ANY, OTHER, 'M', 'F', 'X', 'A', 'O', undefined];
    const collectionDefinitions = genders.map((gender, i) =>
      collection(`c${i}`, gender === MIXED || gender === 'X' ? DOUBLES_MATCHUP : SINGLES_MATCHUP, 1, gender),
    );
    const tieFormat = { tieFormatName: 'B44', winCriteria: { aggregateValue: true }, collectionDefinitions };
    for (const addEntriesFromTeams of [false, true]) {
      const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat, addEntriesFromTeams });
      expect(
        result.success,
        JSON.stringify({ addEntriesFromTeams, error: result.error, context: result.context }),
      ).toEqual(true);
      expect(result.events.map((event: any) => event.gender)).toEqual(genders);
    }
  });
});

describe('analyzeTournament isDual', () => {
  it('is a dual only when both teams occupy the two draw positions', () => {
    teamTournament({ drawSize: 2 });
    expect(tournamentEngine.analyzeTournament().analysis.isDual).toEqual(true);

    rewriteRecord((tournamentRecord) => {
      const structure = tournamentRecord.events[0].drawDefinitions[0].structures[0];
      for (const assignment of structure.positionAssignments) delete assignment.participantId;
    });
    expect(tournamentEngine.analyzeTournament().analysis.isDual).toEqual(false);
  });
});

describe('tie matchUp substitutions', () => {
  it('derives a substitution order the stored record omits', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT }],
      setState: true,
    });
    const dual = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] } })
      .matchUps[0];
    const [first, second] = dual.sides.find(({ sideNumber }) => sideNumber === 1).participant.individualParticipantIds;
    const getSingles = () =>
      tournamentEngine
        .allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [SINGLES_MATCHUP] } })
        .matchUps.find(({ matchUpTieId }) => matchUpTieId === dual.matchUpId);
    const singles = getSingles();

    let result: any = tournamentEngine.assignTieMatchUpParticipantId({
      tieMatchUpId: singles.matchUpId,
      participantId: first,
      drawId,
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.replaceTieMatchUpParticipantId({
      tieMatchUpId: singles.matchUpId,
      existingParticipantId: first,
      newParticipantId: second,
      substitution: true,
      drawId,
    });
    expect(result.success).toEqual(true);

    rewriteRecord((tournamentRecord) => {
      const structure = tournamentRecord.events[0].drawDefinitions[0].structures[0];
      const stored = structure.matchUps.find(({ matchUpId }) => matchUpId === dual.matchUpId);
      let removed = 0;
      for (const side of stored.sides ?? []) {
        for (const teamCompetitor of side.lineUp ?? []) {
          for (const assignment of teamCompetitor.collectionAssignments ?? []) {
            if (assignment.previousParticipantId) {
              delete assignment.substitutionOrder;
              removed += 1;
            }
          }
        }
      }
      expect(removed).toEqual(1);
    });

    const side = getSingles().sides.find(({ sideNumber }) => sideNumber === 1);
    expect(side.participant.participantId).toEqual(second);
    expect(side.substitutions).toEqual([{ previousParticipantId: first, participantId: second, substitutionOrder: 1 }]);
  });
});

describe('isMatchUpEventType', () => {
  it('an omitted or unknown selector matches nothing rather than throwing', () => {
    expect(isMatchUpEventType()(SINGLES_MATCHUP)).toBeFalsy();
    expect(isMatchUpEventType('NOT_A_TYPE')({ matchUpType: DOUBLES_MATCHUP })).toBeFalsy();
    expect(isMatchUpEventType(SINGLES_MATCHUP)('S')).toEqual(true);
  });
});
