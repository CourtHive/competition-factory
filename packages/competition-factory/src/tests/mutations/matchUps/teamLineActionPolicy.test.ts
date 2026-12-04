import { generateTeamTournament } from '@Tests/mutations/participants/team/generateTestTeamTournament';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, describe, expect, it } from 'vitest';

// constants and fixtures
import POLICY_MATCHUP_ACTIONS_DEFAULT from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import { REMOVE_PARTICIPANT, REPLACE_PARTICIPANT, SCORE, SUBSTITUTION } from '@Constants/matchUpActionConstants';

const TEAM_LINE_ACTIONS = [ASSIGN_PARTICIPANT, REMOVE_PARTICIPANT, REPLACE_PARTICIPANT];

function policyWith(settings: Record<string, unknown>) {
  return {
    [POLICY_TYPE_MATCHUP_ACTIONS]: { ...POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS], ...settings },
  };
}

function structurePolicy({ enabledActions = [] as string[], disabledActions = [] as string[] }) {
  return policyWith({ enabledStructures: [{ stages: [], stageSequences: [], enabledActions, disabledActions }] });
}

// A TEAM draw whose first dual has its first singles line holding one player on side 1 (side 2 empty), and its
// second singles line holding a player on each side.
function setup() {
  const { tournamentRecord, drawId } = generateTeamTournament({ drawSize: 4, singlesCount: 2, doublesCount: 1 });
  tournamentEngine.setState(tournamentRecord);

  const dual = tournamentEngine
    .allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] }, inContext: true })
    .matchUps.find(({ tieMatchUps }) => tieMatchUps?.length);
  const [lineA, lineB] = dual.tieMatchUps.filter(({ matchUpType }) => matchUpType === SINGLES_MATCHUP);
  const [team1, team2] = dual.sides.map((side) => side.participant);

  const assign = (tieMatchUpId: string, participantId: string) =>
    expect(tournamentEngine.assignTieMatchUpParticipantId({ tieMatchUpId, participantId, drawId }).success).toEqual(
      true,
    );
  assign(lineA.matchUpId, team1.individualParticipantIds[0]);
  assign(lineB.matchUpId, team1.individualParticipantIds[1]);
  assign(lineB.matchUpId, team2.individualParticipantIds[1]);

  const actionTypes = (matchUpId: string, sideNumber: number) =>
    tournamentEngine.matchUpActions({ matchUpId, sideNumber, drawId }).validActions.map(({ type }) => type);

  return { drawId, lineA: lineA.matchUpId, lineB: lineB.matchUpId, actionTypes };
}

describe('the matchUpActions policy governs TEAM line actions', () => {
  afterEach(() => {
    tournamentEngine.attachPolicies({ policyDefinitions: POLICY_MATCHUP_ACTIONS_DEFAULT, allowReplacement: true });
  });

  it('offers ASSIGN, REMOVE_PARTICIPANT and REPLACE_PARTICIPANT under the default policy', () => {
    const { lineA, actionTypes } = setup();
    expect(actionTypes(lineA, 2)).toContain(ASSIGN_PARTICIPANT);
    expect(actionTypes(lineA, 1)).toEqual(expect.arrayContaining([REMOVE_PARTICIPANT, REPLACE_PARTICIPANT]));
  });

  it('honours disabledActions for each line action', () => {
    const { lineA, actionTypes } = setup();
    for (const action of TEAM_LINE_ACTIONS) {
      const result = tournamentEngine.attachPolicies({
        policyDefinitions: structurePolicy({ disabledActions: [action] }),
        allowReplacement: true,
      });
      expect(result.success).toEqual(true);
      const offered = [...actionTypes(lineA, 1), ...actionTypes(lineA, 2)];
      expect(offered).not.toContain(action);
      for (const other of TEAM_LINE_ACTIONS.filter((a) => a !== action)) expect(offered).toContain(other);
    }
  });

  it('honours a restrictive enabledActions', () => {
    const { lineA, actionTypes } = setup();
    tournamentEngine.attachPolicies({
      policyDefinitions: structurePolicy({ enabledActions: [SCORE] }),
      allowReplacement: true,
    });
    const offered = [...actionTypes(lineA, 1), ...actionTypes(lineA, 2)];
    for (const action of TEAM_LINE_ACTIONS) expect(offered).not.toContain(action);

    tournamentEngine.attachPolicies({
      policyDefinitions: structurePolicy({ enabledActions: [REMOVE_PARTICIPANT] }),
      allowReplacement: true,
    });
    expect(actionTypes(lineA, 1)).toContain(REMOVE_PARTICIPANT);
    expect(actionTypes(lineA, 1)).not.toContain(REPLACE_PARTICIPANT);
    expect(actionTypes(lineA, 2)).not.toContain(ASSIGN_PARTICIPANT);
  });
});

describe('substitution flags are read from the attached matchUpActions policy', () => {
  afterEach(() => {
    tournamentEngine.attachPolicies({ policyDefinitions: POLICY_MATCHUP_ACTIONS_DEFAULT, allowReplacement: true });
  });

  it('substituteWithoutScore attached offers SUBSTITUTION before a score, as when passed with the call', () => {
    const { drawId, lineB, actionTypes } = setup();
    expect(actionTypes(lineB, 1)).not.toContain(SUBSTITUTION);

    const passed = tournamentEngine.matchUpActions({
      policyDefinitions: policyWith({ substituteWithoutScore: true }),
      matchUpId: lineB,
      sideNumber: 1,
      drawId,
    });
    expect(passed.validActions.map(({ type }) => type)).toContain(SUBSTITUTION);

    tournamentEngine.attachPolicies({
      policyDefinitions: policyWith({ substituteWithoutScore: true }),
      allowReplacement: true,
    });
    expect(actionTypes(lineB, 1)).toContain(SUBSTITUTION);
  });

  it('substituteAfterCompleted attached offers SUBSTITUTION on a completed line, as when passed with the call', () => {
    const { drawId, lineB, actionTypes } = setup();
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    const scored = tournamentEngine.setMatchUpStatus({ matchUpId: lineB, outcome, drawId });
    expect(scored.error).toBeUndefined();
    expect(scored.success).toEqual(true);
    expect(actionTypes(lineB, 1)).not.toContain(SUBSTITUTION);

    const passed = tournamentEngine.matchUpActions({
      policyDefinitions: policyWith({ substituteAfterCompleted: true }),
      matchUpId: lineB,
      sideNumber: 1,
      drawId,
    });
    expect(passed.validActions.map(({ type }) => type)).toContain(SUBSTITUTION);

    tournamentEngine.attachPolicies({
      policyDefinitions: policyWith({ substituteAfterCompleted: true }),
      allowReplacement: true,
    });
    expect(actionTypes(lineB, 1)).toContain(SUBSTITUTION);
  });
});
