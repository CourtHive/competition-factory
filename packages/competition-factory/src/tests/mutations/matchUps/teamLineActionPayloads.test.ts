import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and fixtures
import POLICY_MATCHUP_ACTIONS_DEFAULT from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { OFFICIAL } from '@Constants/participantRoles';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  CHECK_IN,
  CLEAR_SCORE,
  PENALTY,
  REFEREE,
  REMOVE_PARTICIPANT,
  REMOVE_SUBSTITUTION,
  REPLACE_PARTICIPANT,
  SCHEDULE,
  SCORE,
  SCOREKEEPER,
  SUBSTITUTION,
} from '@Constants/matchUpActionConstants';

// The contract: an action that matchUpActions offers for a TEAM line, called through its own `method`
// with its own `payload` and the choices filled into the fields that payload declares, succeeds.
// Found by randomized testing: REPLACE_PARTICIPANT declared `participantId`, while its writer reads
// `newParticipantId`, so every offered replacement was refused with ERR_MISSING_PARTICIPANT_ID.

const drawId = 'd';
const LINE_INDEX = 4; // the fifth line of the first dual, as in the randomized-testing report

const policyDefinitions = {
  [POLICY_TYPE_MATCHUP_ACTIONS]: {
    ...POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS],
    substituteAfterCompleted: true,
    substituteWithoutScore: true,
  },
};

function setup() {
  const {
    tournamentRecord,
    drawIds: [generatedDrawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, eventType: TEAM, drawId }],
    nonRandom: 84,
  });
  expect(generatedDrawId).toEqual(drawId);
  tournamentEngine.setState(tournamentRecord);
  const result: any = generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true });
  expect(result.success).toEqual(true);
  return getLine();
}

function getDual() {
  const { matchUps } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM_MATCHUP], roundNumbers: [1] },
  });
  return matchUps.toSorted((a, b) => a.roundPosition - b.roundPosition)[0];
}

function getLine(matchUpId?: string) {
  const dual = getDual();
  return matchUpId ? dual.tieMatchUps.find((tie) => tie.matchUpId === matchUpId) : dual.tieMatchUps[LINE_INDEX];
}

function sideParticipantIds(line, sideNumber: number): string[] {
  const side = line.sides.find((s) => s.sideNumber === sideNumber);
  return side?.participant?.individualParticipantIds ?? (side?.participantId ? [side.participantId] : []);
}

function getAction(matchUpId: string, type: string, sideNumber = 1) {
  const result: any = tournamentEngine.matchUpActions({ matchUpId, sideNumber, policyDefinitions, drawId });
  expect(result.error).toBeUndefined();
  const action = result.validActions.find((candidate) => candidate.type === type);
  expect(action, `${type} offered`).toBeDefined();
  expect(action.method).toBeDefined();
  return action;
}

// fills only the fields the offered payload declares: a choice under any other name is the mismatch
function takeAction(action, choices: Record<string, unknown> = {}) {
  const declared = Object.keys(action.payload);
  for (const key of Object.keys(choices)) expect(declared, `${action.type} payload declares ${key}`).toContain(key);
  const result: any = tournamentEngine[action.method]({ ...action.payload, ...choices });
  expect(result.error, `${action.type} via ${action.method}`).toBeUndefined();
  expect(result.success).toEqual(true);
  return result;
}

// every individual on a line's side belongs to the team on that side of the dual, and no one plays both sides
function expectLineUpsConsistent() {
  const dual = getDual();
  for (const line of dual.tieMatchUps) {
    const ids = [1, 2].map((sideNumber) => sideParticipantIds(line, sideNumber));
    expect(ids[0].filter((id) => ids[1].includes(id))).toEqual([]);
    for (const sideNumber of [1, 2]) {
      const team = dual.sides.find((s) => s.sideNumber === sideNumber).participant;
      for (const id of ids[sideNumber - 1]) expect(team.individualParticipantIds).toContain(id);
    }
  }
}

describe('TEAM line actions: an offered payload is accepted by its own method', () => {
  it('REPLACE_PARTICIPANT replaces the existing player with the offered one', () => {
    const line = setup();
    const action = getAction(line.matchUpId, REPLACE_PARTICIPANT);
    const [existingParticipantId] = action.existingParticipantIds;
    const [newParticipantId] = action.availableParticipantIds;

    takeAction(action, { existingParticipantId, newParticipantId });

    const ids = sideParticipantIds(getLine(line.matchUpId), 1);
    expect(ids).toContain(newParticipantId);
    expect(ids).not.toContain(existingParticipantId);
    expectLineUpsConsistent();
  });

  it('REMOVE_PARTICIPANT removes the existing player', () => {
    const line = setup();
    const action = getAction(line.matchUpId, REMOVE_PARTICIPANT);
    const [participantId] = action.existingParticipantIds;

    takeAction(action, { participantId });

    expect(sideParticipantIds(getLine(line.matchUpId), 1)).not.toContain(participantId);
    expectLineUpsConsistent();
  });

  it('ASSIGN_PARTICIPANT places the offered player on an emptied side', () => {
    const line = setup();
    takeAction(getAction(line.matchUpId, REMOVE_PARTICIPANT), { participantId: sideParticipantIds(line, 1)[0] });

    const action = getAction(line.matchUpId, ASSIGN_PARTICIPANT);
    const [participantId] = action.availableParticipantIds;
    takeAction(action, { participantId });

    expect(sideParticipantIds(getLine(line.matchUpId), 1)).toEqual([participantId]);
    expectLineUpsConsistent();
  });

  it('SUBSTITUTION substitutes the offered player for the existing one', () => {
    const line = setup();
    const action = getAction(line.matchUpId, SUBSTITUTION);
    const [existingParticipantId] = action.existingParticipantIds;
    const [substituteParticipantId] = action.availableParticipantIds;

    takeAction(action, { existingParticipantId, substituteParticipantId });

    const ids = sideParticipantIds(getLine(line.matchUpId), 1);
    expect(ids).toContain(substituteParticipantId);
    expect(ids).not.toContain(existingParticipantId);
    expectLineUpsConsistent();
  });

  it('REMOVE_SUBSTITUTION restores the substituted player', () => {
    const line = setup();
    const substitution = getAction(line.matchUpId, SUBSTITUTION);
    const [existingParticipantId] = substitution.existingParticipantIds;
    const [substituteParticipantId] = substitution.availableParticipantIds;
    takeAction(substitution, { existingParticipantId, substituteParticipantId });

    const action = getAction(line.matchUpId, REMOVE_SUBSTITUTION);
    expect(action.substitutedParticipantIds).toEqual([substituteParticipantId]);
    takeAction(action, { participantId: substituteParticipantId });

    const ids = sideParticipantIds(getLine(line.matchUpId), 1);
    expect(ids).toContain(existingParticipantId);
    expect(ids).not.toContain(substituteParticipantId);
    expectLineUpsConsistent();
  });

  it('REFEREE assigns an official', () => {
    const line = setup();
    const added: any = tournamentEngine.addParticipant({
      returnParticipant: true,
      participant: {
        person: { standardFamilyName: 'Official', standardGivenName: 'Line' },
        participantType: INDIVIDUAL,
        participantRole: OFFICIAL,
      },
    });
    expect(added.success).toEqual(true);
    const participantId = added.participant.participantId;
    takeAction(getAction(line.matchUpId, REFEREE), { participantId });
    expect(getLine(line.matchUpId).schedule.official).toEqual(participantId);
    expectLineUpsConsistent();
  });

  it('SCHEDULE adds schedule items', () => {
    const line = setup();
    takeAction(getAction(line.matchUpId, SCHEDULE), { schedule: { scheduledTime: '10:00' } });
    expect(getLine(line.matchUpId).schedule.scheduledTime).toContain('10:00');
    expectLineUpsConsistent();
  });

  it('PENALTY records a penalty against a player on the line', () => {
    const line = setup();
    const participantIds = [sideParticipantIds(line, 1)[0]];
    const result = takeAction(getAction(line.matchUpId, PENALTY), {
      penaltyType: 'BALL_ABUSE',
      penaltyCode: 'ORGCODE',
      participantIds,
    });
    expect(result.penaltyId).toBeDefined();
    expectLineUpsConsistent();
  });

  it('CHECK_IN checks a player on the line in', () => {
    const line = setup();
    takeAction(getAction(line.matchUpId, CHECK_IN), { participantId: sideParticipantIds(line, 1)[0] });
    expectLineUpsConsistent();
  });

  it('SCOREKEEPER assigns a scorekeeper', () => {
    const line = setup();
    const participantId = tournamentEngine.getParticipants().participants[0].participantId;
    takeAction(getAction(line.matchUpId, SCOREKEEPER), { participantId });
    expectLineUpsConsistent();
  });

  it('SCORE records an outcome and CLEAR_SCORE removes it', () => {
    const line = setup();
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    takeAction(getAction(line.matchUpId, SCORE), { outcome });
    expect(getLine(line.matchUpId).winningSide).toEqual(1);

    takeAction(getAction(line.matchUpId, CLEAR_SCORE));
    expect(getLine(line.matchUpId).winningSide).toBeUndefined();
    expectLineUpsConsistent();
  });
});
