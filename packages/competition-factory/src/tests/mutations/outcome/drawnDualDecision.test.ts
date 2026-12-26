import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { TALLY } from '@Constants/extensionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'drawn-dual-decision';
const won = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const dual = () =>
  defined((engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find((m) => m.tieMatchUps));

/** How many duals each position has won, lost and drawn. */
function standings() {
  const structures = defined(engine.getEvent({ drawId }).drawDefinition.structures);
  const group = defined(structures.flatMap((structure) => structure.structures ?? [])[0]);
  return defined(group.positionAssignments).map((element) => {
    const tally = firstClassOrExtension({ attribute: 'tally', name: TALLY, element });
    return [tally?.matchUpsWon ?? 0, tally?.matchUpsLost ?? 0, tally?.matchUpsTied ?? 0];
  });
}

afterEach(() => vi.restoreAllMocks());

it.each([ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF])('a dual drawn in a %s can be given a winner', (drawType) => {
  const collectionDefinitions = [
    {
      matchUpFormat: 'SET3-S:6/TB7',
      collectionName: 'Singles',
      collectionId: 'singles',
      matchUpType: SINGLES,
      matchUpCount: 2,
      matchUpValue: 1,
    },
  ];
  const tieFormat = { winCriteria: { valueGoal: 1.5 }, collectionDefinitions };
  mocks.generateTournamentRecord({
    drawProfiles: [{ eventType: TEAM, drawSize: 4, tieFormat, drawType, drawId }],
    nonRandom: 5,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const { matchUpId, tieMatchUps } = dual();
  defined(tieMatchUps).forEach((line, index) => {
    const result = engine.setMatchUpStatus({ matchUpId: line.matchUpId, outcome: won(index + 1), drawId });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  });
  expect(dual()).toMatchObject({ matchUpStatus: COMPLETED });
  expect(dual().winningSide).toBeUndefined();
  const level = dual().score?.scoreStringSide1;

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const overtime = { decidedIn: 'EXTERNAL', decidedBy: { method: 'OFFICIAL_DECISION' } } as const;
  const outcome = { matchUpStatus: COMPLETED, winningSide: 2, score: { overtime } } as const;
  const result = engine.setMatchUpStatus({ outcome, matchUpId, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(dual()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  expect(dual().score?.scoreStringSide1).toBe(level);
  const decided = standings();
  expect(decided.filter(([wins]) => wins === 1)).toHaveLength(1);
  expect(decided.filter(([, losses]) => losses === 1)).toHaveLength(1);
});
