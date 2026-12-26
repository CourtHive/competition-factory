import { prepareCall, playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { findTarget, POLICY_OFF, won } from '@Tests/testHarness/outcome/directionFixtures';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import * as decision from '@Mutate/matchUps/outcome/decide';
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
      expect(engine.setMatchUpStatus({ drawId, matchUpId: findTarget(target), outcome: win }).success).toBe(true);
    } else {
      for (const singlesLine of [0, 1, 2]) {
        const matchUpId = findTarget({ ...target, singlesLine });
        expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: win }).success).toBe(true);
      }
    }
    return { drawId, matchUpId: findTarget({ ...target, singlesLine: held ? 0 : 3 }), outcome: held ? won(side) : win };
  });
}

/** each notice's topic and payload, whatever writer it names and in whatever order */
const announced = (notices: string[]) =>
  notices
    .map((notice) => {
      const [topic, ...payload] = notice.split(' ');
      const { context: _context, ...value } = JSON.parse(payload.join(' '));
      return `${topic} ${JSON.stringify(value)}`;
    })
    .sort((a, b) => a.localeCompare(b));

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
    const older = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const reference = playCall(call);
    older.mockRestore();
    expect(reference.result.success).toBe(true);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const planned = playCall(call);
    expect(recorder).not.toHaveBeenCalled();
    expect(planned.result).toEqual(reference.result);
    expect(planned.record).toEqual(reference.record);
    expect(announced(planned.notices)).toEqual(announced(reference.notices));
  },
);
