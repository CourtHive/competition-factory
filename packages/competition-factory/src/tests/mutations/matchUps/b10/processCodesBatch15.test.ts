import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';

const drawId = 'drawId';
const matchUpId = 'm-1-1';

const storedProcessCodes = () =>
  tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpIds: [matchUpId] }, inContext: false }).matchUps[0]
    .processCodes;

// the stored record as an import would hold it: its own code, none of the policy's default codes
const importProcessCodes = (processCodes: string[]) => {
  const { tournamentRecord } = tournamentEngine.getTournament();
  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (node.matchUpId === matchUpId) node.processCodes = [...processCodes];
    Object.values(node).forEach(visit);
  };
  visit(tournamentRecord);
  tournamentEngine.setState(tournamentRecord);
};

it('reopening a default keeps a process code the policy did not write', () => {
  mocksEngine.generateTournamentRecord({
    policyDefinitions: {
      [POLICY_TYPE_SCORING]: {
        processCodes: { incompleteAssignmentsOnDefault: ['RANKING.IGNORE'] },
        requireParticipantsForScoring: false,
      },
    },
    drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm', automated: false }],
    setState: true,
  });

  let result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
    matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);
  expect(storedProcessCodes()).toEqual(['RANKING.IGNORE']);

  importProcessCodes(['IMPORTED']);
  result = tournamentEngine.setMatchUpStatus({ outcome: { matchUpStatus: TO_BE_PLAYED }, matchUpId, drawId });
  expect(result.success).toEqual(true);
  expect(storedProcessCodes()).toEqual(['IMPORTED']);
});
