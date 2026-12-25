import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A REFUSED TEAM CORRECTION WRITES NOTHING.
 *
 * Correcting a line of a decided dual, or the award of a dual, is run whole on a copy of the record
 * (`outcome/plan/recordedCall.ts`) before anything is written. The writes these corrections make after their first one
 * (removing what the dual directed, replacing the line's result, retallying the dual) can each fail, and a failure on
 * the copy is the call's answer: the error is returned, the stored record is exactly as it was, and no notice is
 * emitted. The call is not run again on the stored record, where it would write before it refused.
 *
 * This is fault injection: nothing in ordinary play makes these writes fail, so each failure is forced at the
 * `modifyMatchUpScore` site its `context` names (as in `cascadeWriteErrorsReachTheCaller.test.ts`). The control is
 * `forced.hits`: a site the call never reached would pass vacuously.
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

beforeEach(() => {
  forced.context = undefined;
  forced.hits = 0;
});

afterEach(() => {
  setSubscriptions({});
});

const recordNow = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
const matchUps = (drawId: string): any[] =>
  tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];

type Shape = 'line correction' | 'award correction' | 'carried correction';

/** A TEAM draw with a decided first dual; returns the correction to refuse. */
function prepare(drawType: string, shape: Shape) {
  const drawId = 'team-correction';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, eventType: TEAM, tieFormat: resolveTieFormat(DOMINANT_DUO) }],
    nonRandom: 300001,
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  const dual = matchUps(drawId).find((m) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 1);

  if (shape === 'award correction') {
    const awarded = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: RETIRED, winningSide: 1 },
      matchUpId: dual.matchUpId,
      drawId,
    });
    expect(awarded.success).toBe(true);
    // Turning the tally back on with the correction keeps it on the copied write.
    return { drawId, matchUpId: dual.matchUpId, outcome: { winningSide: 2 }, flags: { enableAutoCalc: true } };
  }

  if (shape === 'carried correction') {
    // Both duals feed one consolation dual, so the corrected exit lands beside a team already seated there.
    const flags = { propagateExitStatus: true };
    const beside = matchUps(drawId).find((m) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 2);
    for (const matchUpId of [beside.matchUpId, dual.matchUpId]) {
      const won = tournamentEngine.setMatchUpStatus({ outcome: { winningSide: 1 }, matchUpId, drawId, ...flags });
      expect(won.success).toBe(true);
    }
    return { drawId, matchUpId: dual.matchUpId, outcome: { matchUpStatus: WALKOVER, winningSide: 2 }, flags };
  }

  const lines = matchUps(drawId).filter((m) => m.matchUpTieId === dual.matchUpId);
  for (const line of lines) {
    const decided = tournamentEngine.setMatchUpStatus({
      matchUpId: line.matchUpId,
      outcome: { winningSide: 1 },
      drawId,
    });
    expect(decided.success).toBe(true);
  }
  return { drawId, matchUpId: lines[0].matchUpId, outcome: { winningSide: 2 }, flags: {} };
}

const CASES: { drawType: string; shape: Shape; context: string }[] = [
  // a line corrected under an FMLC dual: the dual's retally, the replacement line's score, the removal of what the
  // line directed
  { drawType: FIRST_MATCH_LOSER_CONSOLATION, shape: 'line correction', context: 'updateTieMatchUpScore' },
  { drawType: FIRST_MATCH_LOSER_CONSOLATION, shape: 'line correction', context: 'attemptToModifyScore' },
  { drawType: FIRST_MATCH_LOSER_CONSOLATION, shape: 'line correction', context: 'removeDirectedParticipants' },
  // a dual's award corrected as its tally is turned back on: the removal of what the dual directed
  ...[FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, DOUBLE_ELIMINATION, COMPASS].map((drawType) => ({
    context: 'removeDirectedParticipants',
    shape: 'award correction' as Shape,
    drawType,
  })),
  // a dual's winner replaced by the other team's walkover: that removal, then the replacement result
  ...[FIRST_MATCH_LOSER_CONSOLATION, COMPASS].flatMap((drawType) =>
    ['removeDirectedParticipants', 'attemptToModifyScore'].map((context) => ({
      shape: 'carried correction' as Shape,
      drawType,
      context,
    })),
  ),
];

describe('a TEAM correction refused part-way returns its error with nothing written', () => {
  it.each(CASES)('$drawType $shape: a failed write at $context', ({ drawType, shape, context }) => {
    const { drawId, matchUpId, outcome, flags } = prepare(drawType, shape);
    const before = recordNow();
    forced.context = context;

    let result: any;
    const notices = captureNotices(() => {
      result = tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId, ...flags });
    });

    // the dual's retally is reached twice in one run: once as the line's result is removed, once as the new one lands
    expect(forced.hits, `${context} was reached by the correction`).toBeGreaterThan(0);
    expect(result?.error?.code).toEqual(FORCED_ERROR.code);
    expect(notices).toEqual([]);
    expect(recordNow()).toBe(before);
  });
});
