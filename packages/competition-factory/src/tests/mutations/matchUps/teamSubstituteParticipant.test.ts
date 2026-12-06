import { generateTeamTournament } from '@Tests/mutations/participants/team/generateTestTeamTournament';
import { removeLineUpSubstitutions } from '@Mutate/drawDefinitions/removeLineUpSubstitutions';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { nonScheduleActionTypes } from '@Tests/helpers/nonScheduleActionTypes';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { validateLineUp } from '@Validators/validateTeamLineUp';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import { intersection } from '@Tools/arrays';

// constants and fixtures
import POLICY_MATCHUP_ACTIONS_DEFAULT from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import { DOUBLES_MATCHUP, SINGLES_MATCHUP, TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { PAIR, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { LINEUPS } from '@Constants/extensionConstants';
import {
  INVALID_MATCHUP,
  INVALID_PARTICIPANT_ID,
  INVALID_VALUES,
  MATCHUP_NOT_FOUND,
  MISSING_PARTICIPANT_ID,
} from '@Constants/errorConditionConstants';
import {
  CLEAR_SCORE,
  END,
  PENALTY,
  REFEREE,
  REMOVE_PARTICIPANT,
  REMOVE_SUBSTITUTION,
  REPLACE_PARTICIPANT,
  SCHEDULE,
  SCORE,
  START,
  STATUS,
  SUBSTITUTION,
} from '@Constants/matchUpActionConstants';

const scenario = {
  singlesCount: 3,
  doublesCount: 2,
  drawSize: 16,
  valueGoal: 3,
};

function assignIndividualParticipants(params) {
  const { doublesMatchUpCount, singlesMatchUpCount, teamMatchUpCount, teamParticipants, drawDefinition, teamMatchUps } =
    params;
  const { positionAssignments } = drawDefinition.structures[0];
  const { drawId } = drawDefinition;

  const assignSinglesParticipants = (singlesMatchUp, i) => {
    const tieMatchUpId = singlesMatchUp.matchUpId;
    singlesMatchUp.sides.forEach((side) => {
      const { drawPosition } = side;
      const teamParticipant = teamParticipants.find((teamParticipant) => {
        const { participantId } = teamParticipant;
        const assignment = positionAssignments.find((assignment) => assignment.participantId === participantId);
        return assignment.drawPosition === drawPosition;
      });
      if (teamParticipant) {
        const individualParticipantId = teamParticipant.individualParticipantIds[i];
        const result = tournamentEngine.assignTieMatchUpParticipantId({
          participantId: individualParticipantId,
          tieMatchUpId,
          drawId,
        });
        if (!result.success) console.log(result);
        expect(result.success).toEqual(true);
      }
    });
  };

  const assignDoublesParticipants = (doublesMatchUp, i) => {
    const tieMatchUpId = doublesMatchUp.matchUpId;
    doublesMatchUp.sides.forEach((side) => {
      const { drawPosition } = side;
      const teamParticipant = teamParticipants.find((teamParticipant) => {
        const { participantId } = teamParticipant;
        const assignment = positionAssignments.find((assignment) => assignment.participantId === participantId);
        return assignment.drawPosition === drawPosition;
      });
      if (teamParticipant) {
        const individualParticipantIds = teamParticipant.individualParticipantIds.slice(i * 2, i * 2 + 2);
        individualParticipantIds.forEach((individualParticipantId) => {
          const result = tournamentEngine.assignTieMatchUpParticipantId({
            participantId: individualParticipantId,
            tieMatchUpId,
            drawId,
          });
          if (!result.success) console.log(result);
          expect(result.success).toEqual(true);
        });
      }
    });
  };

  const assignParticipants = (dualMatchUp) => {
    // assign team participants to singlesG matchUps
    const singlesMatchUps = dualMatchUp.tieMatchUps.filter(({ matchUpType }) => matchUpType === SINGLES_MATCHUP);
    singlesMatchUps.slice(0, singlesMatchUpCount).forEach(assignSinglesParticipants);

    // assign team participants to doubles matchUps
    const doublesMatchUps = dualMatchUp.tieMatchUps.filter(({ matchUpType }) => matchUpType === DOUBLES_MATCHUP);
    doublesMatchUps.slice(0, doublesMatchUpCount).forEach(assignDoublesParticipants);
  };

  // assign individual participants to all first round East matchUps
  teamMatchUps
    .filter(({ stageSequence, roundNumber }) => stageSequence === 1 && roundNumber === 1)
    .slice(0, teamMatchUpCount)
    .forEach(assignParticipants);
}

it('can substitute an individual participant in a TEAM tieMatchUp', () => {
  const { tournamentRecord, drawId, valueGoal } = generateTeamTournament(scenario);
  expect(valueGoal).toEqual(scenario.valueGoal);

  tournamentEngine.setState(tournamentRecord);

  let { drawDefinition } = tournamentEngine.getEvent({ drawId });
  let lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS });
  expect(lineUps).toBeUndefined();

  const { participants: teamParticipants } = tournamentEngine.getParticipants({
    participantFilters: { participantTypes: [TEAM_PARTICIPANT] },
  });

  const { matchUps: teamMatchUps } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM_PARTICIPANT] },
  });

  assignIndividualParticipants({
    teamParticipants,
    drawDefinition,
    teamMatchUps,
  });

  drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
  lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS });
  expect(lineUps).not.toBeUndefined();

  const { participants: pairParticipants } = tournamentEngine.getParticipants({
    participantFilters: { participantTypes: [PAIR] },
    withDraws: true,
  });

  expect(pairParticipants.length).toEqual(32);

  const { matchUps } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { readyToScore: true },
  });

  const singlesMatchUps = matchUps.filter(({ matchUpType }) => matchUpType === SINGLES_MATCHUP);
  expect(singlesMatchUps.length).toEqual(24);

  const singlesMatchUpId = singlesMatchUps[0].matchUpId;

  let result = tournamentEngine.matchUpActions({
    matchUpId: singlesMatchUpId,
    drawId,
  });
  let validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([REFEREE, SCHEDULE, PENALTY, STATUS, SCORE, REMOVE_PARTICIPANT, START, END]);

  result = tournamentEngine.matchUpActions({
    policyDefinitions: {
      [POLICY_TYPE_MATCHUP_ACTIONS]: {
        substituteWithoutScore: true,
      },
    },
    matchUpId: singlesMatchUpId,
    sideNumber: 1,
    drawId,
  });

  // with policy substituteWithoutScore: true and sideNumber, SUBSTITUTION is possible
  validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([
    REFEREE,
    SCHEDULE,
    PENALTY,
    STATUS,
    SCORE,
    REMOVE_PARTICIPANT,
    REPLACE_PARTICIPANT,
    SUBSTITUTION,
    START,
    END,
  ]);

  let outcome = {
    score: { sets: [{ side1Score: 5, side2Score: 2 }] },
  };

  result = tournamentEngine.setMatchUpStatus({
    matchUpId: singlesMatchUpId,
    outcome,
    drawId,
  });
  expect(result.success).toEqual(true);

  const {
    matchUps: [matchUp],
  } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpIds: [singlesMatchUpId] },
  });
  expect(matchUp.matchUpStatus).toEqual(IN_PROGRESS);
  expect(checkScoreHasValue(matchUp)).toEqual(true);

  result = tournamentEngine.matchUpActions({
    matchUpId: singlesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  // since there is a score removing is not allowed
  expect(validActions).toEqual([REFEREE, SCHEDULE, PENALTY, STATUS, SCORE, CLEAR_SCORE, SUBSTITUTION, START, END]);

  result = tournamentEngine.matchUpActions({
    matchUpId: singlesMatchUpId,
    sideNumber: 1,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  // when there are placed participants
  // actions are the same whether or not there is a sideNumber provided
  expect(validActions).toEqual([
    REFEREE,
    SCHEDULE,
    PENALTY,
    STATUS,
    SCORE,
    CLEAR_SCORE,
    REPLACE_PARTICIPANT,
    SUBSTITUTION,
    START,
    END,
  ]);

  // test doublesMatchUps
  const doublesMatchUps = matchUps.filter(({ matchUpType }) => matchUpType === DOUBLES_MATCHUP);
  expect(doublesMatchUps.length).toEqual(16);

  const doublesMatchUpId = doublesMatchUps[0].matchUpId;
  const originalSides = doublesMatchUps[0].sides;

  result = tournamentEngine.matchUpActions({
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([REFEREE, SCHEDULE, PENALTY, STATUS, SCORE, REMOVE_PARTICIPANT, START, END]);

  result = tournamentEngine.matchUpActions({
    policyDefinitions: {
      [POLICY_TYPE_MATCHUP_ACTIONS]: {
        substituteWithoutScore: true,
      },
    },
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([
    REFEREE,
    SCHEDULE,
    PENALTY,
    STATUS,
    SCORE,
    REMOVE_PARTICIPANT,
    SUBSTITUTION,
    START,
    END,
  ]);

  result = tournamentEngine.setMatchUpStatus({
    matchUpId: doublesMatchUpId,
    outcome,
    drawId,
  });
  expect(result.success).toEqual(true);

  result = tournamentEngine.matchUpActions({
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  expect(validActions).toEqual([REFEREE, SCHEDULE, PENALTY, STATUS, SCORE, CLEAR_SCORE, SUBSTITUTION, START, END]);

  let substitutionAction = result.validActions.find(({ type }) => type === SUBSTITUTION);

  expect(substitutionAction.existingParticipants.length).toEqual(4);
  expect(substitutionAction.availableParticipants.length).toEqual(2);
  // when no sideNumber is provided availableParticiants is an array
  expect(substitutionAction.availableParticipants[0].sideNumber).toEqual(1);
  expect(substitutionAction.availableParticipants[0].participants.length).toEqual(2);

  result = tournamentEngine.matchUpActions({
    matchUpId: doublesMatchUpId,
    sideNumber: 3,
    drawId,
  });
  expect(result.error).toEqual(INVALID_VALUES);

  const targetSideNumber = 2;
  result = tournamentEngine.matchUpActions({
    sideNumber: targetSideNumber,
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  expect(validActions).toEqual([
    REFEREE,
    SCHEDULE,
    PENALTY,
    STATUS,
    SCORE,
    CLEAR_SCORE,
    REPLACE_PARTICIPANT,
    SUBSTITUTION,
    START,
    END,
  ]);

  substitutionAction = result.validActions.find(({ type }) => type === SUBSTITUTION);

  expect(substitutionAction.existingParticipants.length).toEqual(2);
  expect(substitutionAction.availableParticipants.length).toEqual(2);

  const { availableParticipantIds, existingParticipantIds } = substitutionAction;
  let { method, payload } = substitutionAction;

  const substituteParticipantId = availableParticipantIds[0];
  Object.assign(payload, { substituteParticipantId });

  // method is 'substituteParticipant'
  result = tournamentEngine[method](payload);
  expect(result.error).toEqual(MISSING_PARTICIPANT_ID);

  const existingParticipantId = existingParticipantIds[0];
  Object.assign(payload, { existingParticipantId });

  result = tournamentEngine[method]({
    ...payload, // order is important!
    matchUpId: 'bogusMatchUpid',
  });
  expect(result.error).toEqual(MATCHUP_NOT_FOUND);

  result = tournamentEngine[method]({
    ...payload, // order is important!
    matchUpId: teamMatchUps[0].matchUpId,
  });
  expect(result.error).toEqual(INVALID_MATCHUP);

  result = tournamentEngine[method]({
    ...payload, // order is important!
    existingParticipantId: substituteParticipantId,
  });
  expect(result.error).toEqual(INVALID_PARTICIPANT_ID);

  result = tournamentEngine[method]({
    ...payload, // order is important!
    substituteParticipantId: existingParticipantId,
  });
  expect(result.error).toEqual(INVALID_PARTICIPANT_ID);

  result = tournamentEngine[method]({
    ...payload, // order is important!
    sideNumber: 1, // specifying a sideNumber which does not correspond to the side of the participants
  });
  expect(result.error).toEqual(INVALID_PARTICIPANT_ID);

  result = tournamentEngine[method](payload);
  expect(result.success).toEqual(true);

  const allMatchUps = tournamentEngine.allTournamentMatchUps().matchUps;
  let targetMatchUp = allMatchUps.find(({ matchUpId }) => matchUpId === doublesMatchUpId);

  const modifiedSides = targetMatchUp.sides;

  // expect the side that DID NOT have a substitution to be equivalent
  expect(originalSides.find(({ sideNumber }) => sideNumber !== targetSideNumber).participantId).toEqual(
    modifiedSides.find(({ sideNumber }) => sideNumber !== targetSideNumber).participantId,
  );

  // expect the side that DID have a substitution to be different
  expect(originalSides.find(({ sideNumber }) => sideNumber === targetSideNumber).participantId).not.toEqual(
    modifiedSides.find(({ sideNumber }) => sideNumber === targetSideNumber).participantId,
  );

  // expect the side that DID have a substitution to have one individualParticipantId that is equivalent
  const originalSideIndividualParticipantIds = originalSides.find(({ sideNumber }) => sideNumber === targetSideNumber)
    .participant.individualParticipantIds;
  const modifiedSideIndividualParticipantIds = modifiedSides.find(({ sideNumber }) => sideNumber === targetSideNumber)
    .participant.individualParticipantIds;

  expect(intersection(originalSideIndividualParticipantIds, modifiedSideIndividualParticipantIds).length).toEqual(1);

  expect(modifiedSideIndividualParticipantIds.includes(substituteParticipantId)).toEqual(true);

  const teamLineUps = allMatchUps
    .find(({ matchUpId }) => matchUpId === targetMatchUp.matchUpTieId)
    .sides.map(({ lineUp }) => lineUp);
  expect(teamLineUps.every((lineUp) => validateLineUp({ lineUp }).valid)).toEqual(true);

  const modifiedLineUp = teamLineUps.find((lineUp) =>
    lineUp.some(({ collectionAssignments }) =>
      collectionAssignments.some(({ substitutionOrder }) => substitutionOrder),
    ),
  );

  // removeLineUpSubstitutions is used when Directing Winning/Losing teams and copying lineUp into subsequent matchUps
  const prunedLineUp = removeLineUpSubstitutions({
    lineUp: modifiedLineUp,
  });

  // expect the number of participants in the lineUp to be the same
  expect(modifiedLineUp.length).toEqual(prunedLineUp?.length);

  // expect the aggregate number of collectionAssignments in prunedLineUp to be one less
  expect(prunedLineUp).toBeDefined();
  if (prunedLineUp) {
    expect(modifiedLineUp.flatMap((assignment) => assignment.collectionAssignments).length).toEqual(
      prunedLineUp.flatMap((assignment) => assignment.collectionAssignments).length + 1,
    );
  }

  // expect there to be SOME collectionAssignments with substitutionOrder in prunedLineUp
  expect(
    modifiedLineUp
      .flatMap((assignment) => assignment.collectionAssignments)
      .some(({ substitutionOrder }) => substitutionOrder),
  ).toEqual(true);

  // expect there to be NO collectionAssignments with substitutionOrder in prunedLineUp
  expect(prunedLineUp).toBeDefined();
  if (prunedLineUp) {
    expect(
      prunedLineUp
        .flatMap((assignment) => assignment.collectionAssignments)
        .some(({ substitutionOrder }) => substitutionOrder),
    ).toEqual(false);
  }

  result = mocksEngine.generateOutcomeFromScoreString({
    scoreString: '7-5 7-5',
    winningSide: 1,
  });
  outcome = result.outcome;

  result = tournamentEngine.setMatchUpStatus({
    matchUpId: doublesMatchUpId,
    outcome,
    drawId,
  });
  expect(result.success).toEqual(true);

  result = tournamentEngine.matchUpActions({
    sideNumber: targetSideNumber,
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  expect(validActions).toEqual([
    REFEREE,
    PENALTY,
    SCORE,
    CLEAR_SCORE,
    REMOVE_PARTICIPANT,
    REPLACE_PARTICIPANT,
    REMOVE_SUBSTITUTION,
    START,
    END,
  ]);

  result = tournamentEngine.devContext(true).matchUpActions({
    sideNumber: 3 - targetSideNumber,
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  expect(validActions).toEqual([
    REFEREE,
    PENALTY,
    SCORE,
    CLEAR_SCORE,
    // REMOVE_PARTICIPANT, // this option is not available for the side that has no substitution!
    REPLACE_PARTICIPANT,
    START,
    END,
  ]);

  // since there has been a substitution, processCodes should be present
  targetMatchUp = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpIds: [doublesMatchUpId] },
    inContext: false,
  }).matchUps[0];

  expect(targetMatchUp.processCodes).toEqual(['RANKING.IGNORE', 'RATING.IGNORE']);

  result = tournamentEngine.matchUpActions({
    policyDefinitions: {
      [POLICY_TYPE_MATCHUP_ACTIONS]: {
        substituteAfterCompleted: true,
      },
    },
    sideNumber: targetSideNumber,
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  expect(validActions).toEqual([
    REFEREE,
    PENALTY,
    SCORE,
    CLEAR_SCORE,
    REMOVE_PARTICIPANT,
    REPLACE_PARTICIPANT,
    REMOVE_SUBSTITUTION,
    SUBSTITUTION,
    START,
    END,
  ]);

  // now remove the substituted participant and check for REMOVE_PARTICIPANT options
  const removalMethod = result.validActions.find(({ type }) => type === REMOVE_PARTICIPANT);
  ({ method, payload } = removalMethod);
  payload.participantId = substituteParticipantId;
  result = tournamentEngine[method](payload);

  expect(result.success).toEqual(true);

  result = tournamentEngine.matchUpActions({
    sideNumber: targetSideNumber,
    matchUpId: doublesMatchUpId,
    drawId,
  });
  validActions = nonScheduleActionTypes(result.validActions);

  expect(validActions).toEqual([REFEREE, PENALTY, SCORE, CLEAR_SCORE, REPLACE_PARTICIPANT, START, END]);

  // if there are no substitutions then processCodes should be removed
  targetMatchUp = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: {
      matchUpIds: [doublesMatchUpId],
    },
    inContext: false,
  }).matchUps[0];

  expect(targetMatchUp.processCodes).toEqual([]);
});

function makeSubstitution({ drawId, matchUpType, sideNumber }) {
  const matchUps = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpTypes: [matchUpType] },
  }).matchUps;

  const matchUpId = matchUps.find((s) => s.sides?.[0]?.participant)?.matchUpId;

  let result = tournamentEngine.matchUpActions({
    policyDefinitions: {
      [POLICY_TYPE_MATCHUP_ACTIONS]: {
        substituteWithoutScore: true,
      },
    },
    sideNumber,
    matchUpId,
    drawId,
  });
  const substitutionAction = result.validActions.find(({ type }) => type === SUBSTITUTION);

  const { method, payload, availableParticipantIds, existingParticipantIds } = substitutionAction;

  const substituteParticipantId = availableParticipantIds[0];
  const existingParticipantId = existingParticipantIds[0];

  Object.assign(payload, { substituteParticipantId, existingParticipantId });

  // method is 'substituteParticipant'
  result = tournamentEngine[method](payload);
  result.matchUpId = payload.matchUpId;

  return result;
}

it('can substitute a single individual participant in a TEAM tieMatchUp when only one position has been assigned', () => {
  const { tournamentRecord, drawId, valueGoal } = generateTeamTournament(scenario);
  expect(valueGoal).toEqual(scenario.valueGoal);

  tournamentEngine.setState(tournamentRecord);

  let { drawDefinition } = tournamentEngine.getEvent({ drawId });
  let lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS });
  expect(lineUps).toBeUndefined();

  const { participants: teamParticipants } = tournamentEngine.getParticipants({
    participantFilters: { participantTypes: [TEAM_PARTICIPANT] },
  });

  const { matchUps: teamMatchUps } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: {
      matchUpTypes: [TEAM_MATCHUP],
    },
  });

  const matchUpId = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: {
      matchUpTypes: [SINGLES_MATCHUP],
    },
  }).matchUps[0].matchUpId;

  const sideNumber = 1;
  let result = tournamentEngine.matchUpActions({
    policyDefinitions: {
      [POLICY_TYPE_MATCHUP_ACTIONS]: {
        substituteWithoutScore: true,
      },
    },
    sideNumber,
    matchUpId,
    drawId,
  });

  let validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([REFEREE, SCHEDULE, ASSIGN_PARTICIPANT]);

  assignIndividualParticipants({
    doublesMatchUpCount: 0,
    singlesMatchUpCount: 1,
    teamMatchUpCount: 1,
    teamParticipants,
    drawDefinition,
    teamMatchUps,
  });

  drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
  lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS });
  expect(lineUps).not.toBeUndefined();

  result = tournamentEngine.matchUpActions({
    policyDefinitions: {
      [POLICY_TYPE_MATCHUP_ACTIONS]: {
        substituteWithoutScore: true,
      },
    },
    sideNumber,
    matchUpId,
    drawId,
  });

  validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([
    REFEREE,
    SCHEDULE,
    PENALTY,
    STATUS,
    SCORE,
    REMOVE_PARTICIPANT,
    REPLACE_PARTICIPANT,
    SUBSTITUTION,
    START,
    END,
  ]);

  result = makeSubstitution({
    matchUpType: SINGLES_MATCHUP,
    sideNumber,
    drawId,
  });

  const tieMatchUp = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: {
      matchUpIds: [matchUpId],
    },
  }).matchUps[0];

  const matchUpActionsPolicy = POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS];
  const substitutionProcessCodes = matchUpActionsPolicy?.processCodes?.substitution;
  expect(tieMatchUp.processCodes).toEqual(substitutionProcessCodes);

  const side = tieMatchUp.sides.find(({ sideNumber }) => sideNumber === 1);
  expect(side.substitutions.length).toEqual(1);

  const sOrder = result.modifiedLineUp.map((participant) => {
    return participant.collectionAssignments.find((assignment) => assignment.substitutionOrder !== undefined)
      ?.substitutionOrder;
  });
  expect(sOrder).toEqual([0, 1]);

  result = tournamentEngine.matchUpActions({
    policyDefinitions: {
      [POLICY_TYPE_MATCHUP_ACTIONS]: {
        substituteWithoutScore: true,
      },
    },
    sideNumber,
    matchUpId,
    drawId,
  });

  validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([
    REFEREE,
    SCHEDULE,
    PENALTY,
    STATUS,
    SCORE,
    REMOVE_PARTICIPANT,
    REPLACE_PARTICIPANT,
    REMOVE_SUBSTITUTION,
    SUBSTITUTION,
    START,
    END,
  ]);

  result = tournamentEngine.matchUpActions({
    sideNumber,
    matchUpId,
    drawId,
  });

  // without policy allowing substituteWithoutScore, SUBSTITUTION is not available
  validActions = nonScheduleActionTypes(result.validActions);
  expect(validActions).toEqual([
    REFEREE,
    SCHEDULE,
    PENALTY,
    STATUS,
    SCORE,
    REMOVE_PARTICIPANT,
    REPLACE_PARTICIPANT,
    REMOVE_SUBSTITUTION,
    START,
    END,
  ]);
});

// An imported record can hold process codes of its own and lack the policy's substitution codes: undoing a
// substitution removes only the substitution codes, never an unrelated code in their place.
describe('undoing a substitution keeps unrelated process codes', () => {
  const substitutedSingles = () => {
    const { tournamentRecord, drawId } = generateTeamTournament(scenario);
    tournamentEngine.setState(tournamentRecord);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const { participants: teamParticipants } = tournamentEngine.getParticipants({
      participantFilters: { participantTypes: [TEAM_PARTICIPANT] },
    });
    const { matchUps: teamMatchUps } = tournamentEngine.allTournamentMatchUps({
      matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] },
    });
    assignIndividualParticipants({
      doublesMatchUpCount: 0,
      singlesMatchUpCount: 1,
      teamMatchUpCount: 1,
      teamParticipants,
      drawDefinition,
      teamMatchUps,
    });
    const sideNumber = 1;
    const substitution = makeSubstitution({ matchUpType: SINGLES_MATCHUP, sideNumber, drawId });
    expect(substitution.success).toEqual(true);
    return { drawId, matchUpId: substitution.matchUpId, sideNumber };
  };

  // the stored record as an import would hold it: its own code, none of the substitution codes
  const importProcessCodes = (matchUpId: string, processCodes: string[]) => {
    const { tournamentRecord } = tournamentEngine.getTournament();
    const visit = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (node.matchUpId === matchUpId && !node.sides?.[0]?.participant) node.processCodes = [...processCodes];
      Object.values(node).forEach(visit);
    };
    visit(tournamentRecord);
    tournamentEngine.setState(tournamentRecord);
  };

  const storedProcessCodes = (matchUpId: string) =>
    tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpIds: [matchUpId] }, inContext: false })
      .matchUps[0].processCodes;

  const sideAction = ({ drawId, matchUpId, sideNumber }, type: string) =>
    tournamentEngine
      .matchUpActions({
        policyDefinitions: { [POLICY_TYPE_MATCHUP_ACTIONS]: { substituteWithoutScore: true } },
        sideNumber,
        matchUpId,
        drawId,
      })
      .validActions.find((action) => action.type === type);

  it('removing the substitute', () => {
    const target = substitutedSingles();
    importProcessCodes(target.matchUpId, ['IMPORTED']);
    const { method, payload, existingParticipantIds } = sideAction(target, REMOVE_PARTICIPANT);
    const result = tournamentEngine[method]({
      ...payload,
      participantId: payload.participantId ?? existingParticipantIds[0],
    });
    expect(result.success).toEqual(true);
    expect(storedProcessCodes(target.matchUpId)).toEqual(['IMPORTED']);
  });

  it('replacing the substitute', () => {
    const target = substitutedSingles();
    importProcessCodes(target.matchUpId, ['IMPORTED']);
    const { method, payload, existingParticipantIds, availableParticipantIds } = sideAction(
      target,
      REPLACE_PARTICIPANT,
    );
    const result = tournamentEngine[method]({
      ...payload,
      existingParticipantId: existingParticipantIds[0],
      newParticipantId: availableParticipantIds[0],
    });
    expect(result.success).toEqual(true);
    expect(storedProcessCodes(target.matchUpId)).toEqual(['IMPORTED']);
  });
});

// Obligations the first journey pinned only in passing, on their own fixtures (2026-10-17 test-infrastructure
// survey, plan item F: the journeys stay as integration witnesses; these name each contract).
describe('substituteParticipant refusals', () => {
  it('refuses a substitution that names the wrong participants, matchUp or side, and changes nothing', () => {
    const { tournamentRecord, drawId } = generateTeamTournament(scenario);
    tournamentEngine.setState(tournamentRecord);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const { participants: teamParticipants } = tournamentEngine.getParticipants({
      participantFilters: { participantTypes: [TEAM_PARTICIPANT] },
    });
    const { matchUps: teamMatchUps } = tournamentEngine.allTournamentMatchUps({
      matchUpFilters: { matchUpTypes: [TEAM_PARTICIPANT] },
    });
    assignIndividualParticipants({ teamParticipants, drawDefinition, teamMatchUps });

    const doublesMatchUpId = tournamentEngine
      .allTournamentMatchUps({ matchUpFilters: { readyToScore: true } })
      .matchUps.find(({ matchUpType }) => matchUpType === DOUBLES_MATCHUP).matchUpId;
    const substitution = tournamentEngine
      .matchUpActions({
        policyDefinitions: { [POLICY_TYPE_MATCHUP_ACTIONS]: { substituteWithoutScore: true } },
        matchUpId: doublesMatchUpId,
        sideNumber: 2,
        drawId,
      })
      .validActions.find(({ type }) => type === SUBSTITUTION);
    const { method, availableParticipantIds, existingParticipantIds } = substitution;
    const [substituteParticipantId] = availableParticipantIds;
    const [existingParticipantId] = existingParticipantIds;
    const payload = { ...substitution.payload, substituteParticipantId, existingParticipantId };
    const before = tournamentEngine.getEvent({ drawId }).drawDefinition;

    const refusals: [string, any, any][] = [
      ['no existing participant', { ...payload, existingParticipantId: undefined }, MISSING_PARTICIPANT_ID],
      ['an unknown matchUp', { ...payload, matchUpId: 'unknown' }, MATCHUP_NOT_FOUND],
      [
        'the dual matchUp instead of a tieMatchUp',
        { ...payload, matchUpId: teamMatchUps[0].matchUpId },
        INVALID_MATCHUP,
      ],
      [
        'the substitute as the existing participant',
        { ...payload, existingParticipantId: substituteParticipantId },
        INVALID_PARTICIPANT_ID,
      ],
      [
        'the existing participant as the substitute',
        { ...payload, substituteParticipantId: existingParticipantId },
        INVALID_PARTICIPANT_ID,
      ],
      ['a side the participants are not on', { ...payload, sideNumber: 1 }, INVALID_PARTICIPANT_ID],
    ];
    for (const [premise, params, error] of refusals) {
      expect({ premise, error: tournamentEngine[method](params).error }).toEqual({ premise, error });
    }
    expect(tournamentEngine.getEvent({ drawId }).drawDefinition).toEqual(before);

    // control: the same payload, corrected, is accepted
    expect(tournamentEngine[method](payload).success).toEqual(true);
  });
});

describe('removeLineUpSubstitutions', () => {
  it('keeps each position for whoever holds it after substitutions, without the substitution marks', () => {
    const lineUp: any = [
      {
        participantId: 'a',
        collectionAssignments: [
          { collectionId: 'singles', collectionPosition: 1 },
          { collectionId: 'doubles', collectionPosition: 1 },
        ],
      },
      {
        participantId: 'b',
        collectionAssignments: [
          { collectionId: 'singles', collectionPosition: 1, substitutionOrder: 1, previousParticipantId: 'a' },
        ],
      },
    ];
    // the order of the competitors is not part of the result
    const pruned = removeLineUpSubstitutions({ lineUp })?.sort((x, y) =>
      x.participantId.localeCompare(y.participantId, undefined, { numeric: true }),
    );
    expect(pruned).toEqual([
      { participantId: 'a', collectionAssignments: [{ collectionId: 'doubles', collectionPosition: 1 }] },
      { participantId: 'b', collectionAssignments: [{ collectionId: 'singles', collectionPosition: 1 }] },
    ]);
  });

  it('drops a participant whose only position was substituted away', () => {
    const lineUp: any = [
      { participantId: 'a', collectionAssignments: [{ collectionId: 'singles', collectionPosition: 1 }] },
      {
        participantId: 'b',
        collectionAssignments: [
          { collectionId: 'singles', collectionPosition: 1, substitutionOrder: 1, previousParticipantId: 'a' },
        ],
      },
    ];
    expect(removeLineUpSubstitutions({ lineUp })).toEqual([
      { participantId: 'b', collectionAssignments: [{ collectionId: 'singles', collectionPosition: 1 }] },
    ]);
  });

  it('returns nothing for a lineUp that is not an array', () => {
    expect(removeLineUpSubstitutions({ lineUp: undefined as any })).toBeUndefined();
  });
});
