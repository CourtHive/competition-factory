import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
  DOUBLE_ELIMINATION,
  ROUND_ROBIN,
} from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'repeated-line-double-exit';
const exits = [DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const;

/** Every match of the draw as a reader sees it. */
const results = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).map(
    ({ matchUpId, matchUpStatus, winningSide, drawPositions, sideExitProvenance }) => ({
      sideExitProvenance,
      matchUpStatus,
      drawPositions,
      winningSide,
      matchUpId,
    }),
  );

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

afterEach(() => vi.restoreAllMocks());

describe.each([ROUND_ROBIN, SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, DOUBLE_ELIMINATION])(
  '%s',
  (drawType) => {
    it.each(exits.flatMap((dualExit) => exits.map((lineExit) => [dualExit, lineExit] as const)))(
      'a dual entered as a %s stays so when the %s of a line is entered again',
      (dualExit, lineExit) => {
        mocks.generateTournamentRecord({
          drawProfiles: [
            { tieFormat: resolveTieFormat('DOMINANT_DUO'), eventType: TEAM, drawSize: 8, drawType, drawId },
          ],
          nonRandom: 5,
          setState: true,
        });
        const dual = defined(
          (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find((m) => m.tieMatchUps),
        );
        const [line] = defined(dual.tieMatchUps);
        enter(line.matchUpId, { matchUpStatus: lineExit });
        enter(dual.matchUpId, { matchUpStatus: dualExit });
        const before = results();

        const recorder = vi.spyOn(recording, 'recordWholeCall');
        enter(line.matchUpId, { matchUpStatus: lineExit });
        expect(results()).toEqual(before);

        // Changing the line changes only that line.
        enter(line.matchUpId, { matchUpStatus: lineExit === DOUBLE_WALKOVER ? DOUBLE_DEFAULT : DOUBLE_WALKOVER });
        expect(results().find(({ matchUpId }) => matchUpId === dual.matchUpId)?.matchUpStatus).toBe(dualExit);
        expect(results().find(({ matchUpId }) => matchUpId === line.matchUpId)?.matchUpStatus).toBe(
          lineExit === DOUBLE_WALKOVER ? DOUBLE_DEFAULT : DOUBLE_WALKOVER,
        );
        expect(recorder).not.toHaveBeenCalled();
      },
    );
  },
);
