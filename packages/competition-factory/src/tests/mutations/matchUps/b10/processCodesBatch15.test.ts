import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it, vi } from 'vitest';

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

function openDraw() {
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
}

it('reopening a default keeps a process code the policy did not write', () => {
  openDraw();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  let result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
    matchUpId,
    drawId,
  });
  expect(result).toMatchObject({ success: true, context: {} });
  expect(storedProcessCodes()).toEqual(['RANKING.IGNORE']);

  importProcessCodes(['IMPORTED']);
  result = tournamentEngine.setMatchUpStatus({ outcome: { matchUpStatus: TO_BE_PLAYED }, matchUpId, drawId });
  expect(result.success).toEqual(true);
  expect(storedProcessCodes()).toEqual(['IMPORTED']);
  expect(recorder).not.toHaveBeenCalled();
  recorder.mockRestore();
});

it('unassigned sides take the policy code once and release only that code', () => {
  openDraw();
  importProcessCodes(['IMPORTED']);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const params = { drawId, matchUpId };
  const entered = tournamentEngine.setMatchUpStatus({
    ...params,
    outcome: { matchUpStatus: DEFAULTED, winningSide: 2 },
  });
  expect(entered).toMatchObject({ success: true, context: {} });
  expect(storedProcessCodes()).toStrictEqual(['IMPORTED', 'RANKING.IGNORE']);
  expect(tournamentEngine.setMatchUpStatus({ ...params, outcome: { matchUpStatus: TO_BE_PLAYED } }).success).toBe(true);
  expect(storedProcessCodes()).toStrictEqual(['IMPORTED']);
  expect(recorder).not.toHaveBeenCalled();
  recorder.mockRestore();
});
