import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { CHECK_IN } from '@Constants/matchUpActionConstants';

it('only offers operator check-in on explicit request and when the current action policy permits it', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4 }],
    setState: true,
    nonRandom: 904,
  });
  const match = tournamentEngine.allTournamentMatchUps().matchUps.find((m) => m.roundNumber === 1);
  const { drawId, eventId, matchUpId } = match;
  const ids = { tournamentId: tournamentRecord.tournamentId, drawId, eventId, matchUpId };
  const request = { ...ids, operatorAudience: 'director' as const };
  const read = () => tournamentEngine.matchUpActions({ ...request, includeCheckIn: true }).operatorMatch;
  expect(tournamentEngine.matchUpActions(request).operatorMatch).not.toHaveProperty('checkInAllowed');
  expect(read()?.checkInAllowed).toBe(true);
  expect(
    tournamentEngine.attachPolicies({
      drawId,
      policyDefinitions: {
        [POLICY_TYPE_MATCHUP_ACTIONS]: {
          enabledStructures: [{ stages: [], stageSequences: [], enabledActions: [], disabledActions: [CHECK_IN] }],
        },
      },
    }).success,
  ).toBe(true);
  expect(tournamentEngine.matchUpActions(ids).validActions.some((action) => action.type === CHECK_IN)).toBe(false);
  expect(read()?.checkInAllowed).toBe(false);
});
