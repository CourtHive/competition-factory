import { deepCorrectionScenario } from '@Tests/testHarness/exitPropagation/correctionDivergence';
import * as reentry from '@Mutate/matchUps/outcome/plan/settledWinnerReentry';
import { captureNotices } from '../notifications/noticeConformance/harness';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as withdrawal from '@Mutate/matchUps/outcome/plan/withdrawal';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION, DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * Fail the first score write at the named site of a deep correction. An error on the
 * initial result or part-way through a BYE chain must reach the caller before any
 * stored change or notice. The hit count proves the injected failure ran.
 *
 * Withhold only the placement proof needed by this correction to reach the
 * failing write. Then restore it and replay the same request with the fault still armed.
 */
const forced = vi.hoisted(() => ({ context: undefined as string | undefined, hits: 0 }));
const FORCED_ERROR = { code: 'ERR_FORCED', message: 'forced by the test' };

vi.mock('@Mutate/matchUps/score/modifyMatchUpScore', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    modifyMatchUpScore: (params: any) => {
      if (forced.context && params?.context === forced.context) {
        forced.hits += 1;
        return { error: FORCED_ERROR };
      }
      return actual.modifyMatchUpScore(params);
    },
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  forced.context = undefined;
  forced.hits = 0;
});

const matchUps = (drawId: string): any[] =>
  tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];

const recordNow = () => structuredClone(tournamentEngine.getTournament().tournamentRecord);

const alternative = (outcome: any): any => {
  switch (outcome?.matchUpStatus) {
    case DOUBLE_WALKOVER:
      return { matchUpStatus: WALKOVER, winningSide: 1 };
    case DOUBLE_DEFAULT:
      return { matchUpStatus: DEFAULTED, winningSide: 1 };
    case WALKOVER:
      return { matchUpStatus: DOUBLE_WALKOVER };
    case DEFAULTED:
      return {
        matchUpStatus: COMPLETED,
        winningSide: 2,
        score: {
          sets: [
            { side1Score: 3, side2Score: 6, winningSide: 2 },
            { side1Score: 3, side2Score: 6, winningSide: 2 },
          ],
        },
      };
    default:
      return undefined;
  }
};

/** The deep oracle's corrected route: a played prefix, the mistake, the correction. */
const CORRECTION_SITES = [
  // the main write of the correcting outcome itself
  {
    context: 'sms',
    config: {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawSize: 8,
      participantsCount: 8,
      seed: 7000103,
      propagateExitStatus: true,
    },
    cellExit: { matchUpStatus: DEFAULTED, winningSide: 2 },
  },
  // An exit withdrawn along a chain of BYEs with propagation off
  {
    context: 'withdrawExitFromByeChain',
    config: {
      drawType: DOUBLE_ELIMINATION,
      drawSize: 8,
      participantsCount: 5,
      seed: 7000545,
      propagateExitStatus: true,
      doubleExitPropagateBye: false,
    },
    cellExit: { matchUpStatus: DOUBLE_WALKOVER },
  },
];

it.each(CORRECTION_SITES)(
  'a failed write at $context fails the correction and leaves the record unchanged (deep seed $config.seed)',
  ({ context, config, cellExit }) => {
    setSubscriptions({});
    const scenario = deepCorrectionScenario({ config: config as any, cellExit, alternative });
    expect(scenario, 'the scenario composes').toBeDefined();

    // replay the corrected route on a fresh draw, arming the fault only for the correction step
    const drawId = `fault-${context}`;
    const { doubleExitPropagateBye, propagateExitStatus } = config as any;
    mocksEngine.generateTournamentRecord({
      policyDefinitions: {
        [POLICY_TYPE_PROGRESSION]: {
          ...(doubleExitPropagateBye === undefined ? {} : { doubleExitPropagateBye }),
          propagateExitStatus,
        },
      },
      drawProfiles: [
        { drawId, drawType: config.drawType, drawSize: config.drawSize, participantsCount: config.participantsCount },
      ],
      nonRandom: config.seed,
      setState: true,
    });
    const steps = scenario!.corrected;
    const correction = steps.at(-1)!;
    for (const step of steps.slice(0, -1)) {
      const target = matchUps(drawId).find(
        (m) =>
          m.structureName === step.structureName &&
          m.roundNumber === step.roundNumber &&
          m.roundPosition === step.roundPosition,
      );
      const result: any = tournamentEngine.setMatchUpStatus({
        matchUpId: target.matchUpId,
        drawId,
        outcome: step.outcome,
      });
      expect(result.success).toEqual(true);
    }

    forced.context = context;
    const before = recordNow();
    const target = matchUps(drawId).find(
      (m) =>
        m.structureName === correction.structureName &&
        m.roundNumber === correction.roundNumber &&
        m.roundPosition === correction.roundPosition,
    );
    const correct = () =>
      tournamentEngine.setMatchUpStatus({
        matchUpId: target.matchUpId,
        drawId,
        outcome: correction.outcome,
      });

    // The same winner keeps both claims. The other correction takes them back.
    const held =
      context === 'withdrawExitFromByeChain'
        ? vi.spyOn(withdrawal, 'withdrawnClaims').mockReturnValue(undefined)
        : vi.spyOn(reentry, 'standingWinnerClaims').mockReturnValue(undefined);
    const notices = captureNotices(() => {
      expect(correct().error?.code).toEqual(FORCED_ERROR.code);
    });
    expect(forced.hits, `${context} was reached by the correction`).toEqual(1);
    expect(notices).toEqual([]);
    expect(recordNow(), 'a failed write changes nothing').toStrictEqual(before);

    expect(held).toHaveBeenCalled();
    held.mockRestore();
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    expect(correct().success).toBe(true);
    expect(recorder).not.toHaveBeenCalled();
    expect(forced.hits).toBe(1);
    const after = matchUps(drawId);
    expect(after.find((m) => m.matchUpId === target.matchUpId)).toMatchObject(correction.outcome);
    const next = (structureName: string) =>
      after.find((m) => m.structureName === structureName && m.roundNumber === 3 && m.roundPosition === 1);
    if (context === 'sms') {
      expect(next('Main')).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [1, 7] });
      expect(next('Consolation')).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1, drawPositions: [4, 6] });
    } else {
      expect(next('Main')).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [1, 5] });
      expect(next('Backdraw')).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [2, 3] });
    }
  },
);
