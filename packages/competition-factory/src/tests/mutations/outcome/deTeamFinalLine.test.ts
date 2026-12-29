import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { findTarget, POLICY_OFF, won } from '@Tests/testHarness/outcome/directionFixtures';
import { prepareCall, playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { TEAM } from '@Constants/matchUpTypes';

const drawId = 'd';
const target = { structureName: 'Main', roundNumber: 3, roundPosition: 1 };

afterEach(() => vi.restoreAllMocks());

function prepare(side: 1 | 2, policyOff = false, held = false) {
  return prepareCall(() => {
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          drawId,
          drawType: DOUBLE_ELIMINATION,
          drawSize: 8,
          participantsCount: 2,
          eventType: TEAM,
          tieFormat: resolveTieFormat('USTA_COLLEGE'),
        },
      ],
      nonRandom: 1,
      setState: true,
    });
    if (policyOff) expect(engine.attachPolicies({ policyDefinitions: POLICY_OFF }).success).toBe(true);
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const win = { winningSide: side };
    if (held) {
      expect(playFixtureResult({ drawId, matchUpId: findTarget(target), outcome: win }).success).toBe(true);
    } else {
      for (const singlesLine of [0, 1, 2]) {
        const matchUpId = findTarget({ ...target, singlesLine });
        expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: win }).success).toBe(true);
      }
    }
    return { drawId, matchUpId: findTarget({ ...target, singlesLine: held ? 0 : 3 }), outcome: held ? won(side) : win };
  });
}

it.each([
  [1, false, false],
  [2, false, false],
  [1, true, false],
  [2, true, false],
  [2, false, true],
] as const)(
  'a line of the final between the last two teams is planned (side %i, policy off %s, dual already decided %s)',
  (side, off, held) => {
    const call = prepare(side, off, held);
    const dualId = findTarget(target);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const planned = playCall(call);
    expect(recorder).not.toHaveBeenCalled();
    expect(planned.result.success).toBe(true);
    expect(planned.v1Writes).toBe(0);
    const { matchUp } = engine.findMatchUp({ drawId, matchUpId: dualId, inContext: false });
    expect(matchUp).toMatchObject({ matchUpStatus: COMPLETED, winningSide: side });
    expect(matchUp.score?.scoreStringSide1).toBe(side === 1 ? '4-0' : '0-4');
    const completed = matchUp.tieMatchUps?.filter((line) => line.winningSide !== undefined) ?? [];
    expect(completed).toHaveLength(4);
    expect(completed.every((line) => line.winningSide === side)).toBe(true);
    expect(completed.find((line) => line.matchUpId === call.params.matchUpId)?.matchUpStatus).toBe(COMPLETED);
    assertResultNotices({ ...planned, recordBefore: JSON.stringify(call.prepared) });
  },
);
