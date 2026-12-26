import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { getTournamentRecords } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';
import type { Tournament } from '@Types/tournamentTypes';

const drawId = 'carried-exit-after-a-position-change';
const matchUps = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const at = (structureName: string, roundNumber: number, roundPosition: number) =>
  defined(
    matchUps().find(
      (m) => m.structureName === structureName && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
    ),
  );

afterEach(() => vi.restoreAllMocks());

describe.each([COMPASS, OLYMPIC])('%s', (drawType) => {
  it.each([WALKOVER, DEFAULTED] as const)(
    'a BYE beside the match of a loser who took a %s sends them on with it, without the older writer',
    (matchUpStatus) => {
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawSize: 16, drawType, drawId }],
        nonRandom: 1,
        setState: true,
      });
      const { matchUpId, sides } = at('East', 1, 1);
      const reason = matchUpStatus === WALKOVER ? 'W1' : 'D1';
      const outcome = { matchUpStatus, winningSide: 1, sideStatusCodes: { 2: reason } };
      expect(engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId }).success).toBe(true);
      const loser = defined(sides?.find(({ sideNumber }) => sideNumber === 2)?.participantId);
      const west = at('West', 1, 1);
      expect(west.matchUpStatus).toBe(matchUpStatus);

      const writer = vi.spyOn(stateWriter, 'setMatchUpState');
      const beside = at('East', 1, 2);
      const placed = engine.removeDrawPositionAssignment({
        drawPosition: defined(beside.sides?.[1].drawPosition),
        structureId: beside.structureId,
        replaceWithBye: true,
        drawId,
      });
      expect(placed.success, JSON.stringify(placed.error)).toBe(true);
      expect(writer).not.toHaveBeenCalled();

      const reached = at('West', 2, 1);
      const side = defined(reached.sides?.find(({ participantId }) => participantId === loser));
      expect(reached).toMatchObject({ matchUpStatus, sideStatusCodes: { [defined(side.sideNumber)]: reason } });
      expect(reached.winningSide).toBeUndefined();
      expect(reached.score).toBeUndefined();
      expect(drawInvariants(Object.values(getTournamentRecords())[0] as Tournament)).toEqual([]);
    },
  );
});
