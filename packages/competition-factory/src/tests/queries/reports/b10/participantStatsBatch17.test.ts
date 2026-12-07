import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';

const drawSize = 8;

const completedTeamTournament = () => {
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
    drawProfiles: [{ eventType: TEAM_EVENT, drawSize }],
    completeAllMatchUps: true,
    randomWinningSide: true,
    setState: true,
  });
  const teamMatchUps = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM_MATCHUP], roundNumbers: [1] },
  }).matchUps;
  return teamMatchUps[0].sides.map(({ participantId }) => participantId);
};

describe('participant statistics', () => {
  it('filtered to a team, lists only the matchUps that team played', () => {
    const [teamParticipantId] = completedTeamTournament();
    const result: any = tournamentEngine.getParticipantStats({ teamParticipantId });
    expect(result.success).toEqual(true);
    const tieMatchUpIds = new Set(
      tournamentEngine
        .allTournamentMatchUps({ inContext: true })
        .matchUps.filter(({ matchUpTieId, sides }) => matchUpTieId && sides?.some(({ participant }) => participant))
        .filter(({ matchUpTieId }) => {
          const tie = tournamentEngine.findMatchUp({ matchUpId: matchUpTieId, inContext: true }).matchUp;
          return tie.sides.some(({ participantId }) => participantId === teamParticipantId);
        })
        .map(({ matchUpId }) => matchUpId),
    );
    expect(result.relevantMatchUps.length).toBeGreaterThan(0);
    for (const { matchUpId } of result.relevantMatchUps) expect(tieMatchUpIds.has(matchUpId)).toEqual(true);
  });

  it('with individual statistics, counts only teams as participating teams', () => {
    completedTeamTournament();
    const result: any = tournamentEngine.getParticipantStats({ withIndividualStats: true });
    expect(result.participatingTeamsCount).toEqual(drawSize);
  });

  it('with a team and its opponent, tallies both', () => {
    const [teamParticipantId, opponentParticipantId] = completedTeamTournament();
    const result: any = tournamentEngine.getParticipantStats({ teamParticipantId, opponentParticipantId });
    const [teamWon, teamLost] = result.teamStats.matchUps;
    expect(teamWon + teamLost).toBeGreaterThan(0);
    expect(result.opponentStats.matchUps).toEqual([teamLost, teamWon]);
  });
});
