import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/eventConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A REFUSED TEAM CORRECTION WRITES NOTHING.
 *
 * Correcting the winner of a dual beside a team already seated can be run whole on a copy of the record
 * (`outcome/plan/recordedCall.ts`) before anything is written. The writes these corrections make after their first one
 * (removing what the dual directed, writing the replacement result) can each fail, and a failure on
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

/** A TEAM draw with a decided first dual; returns the correction to refuse. */
function prepare() {
  const drawId = 'team-correction';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        drawSize: 8,
        eventType: TEAM,
        tieFormat: resolveTieFormat(DOMINANT_DUO),
      },
    ],
    nonRandom: 300001,
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  const dual = matchUps(drawId).find((m) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 1);

  // Both duals feed one consolation dual, so the corrected exit lands beside a team already seated there.
  const flags = { propagateExitStatus: true };
  const beside = matchUps(drawId).find((m) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 2);
  for (const matchUpId of [beside.matchUpId, dual.matchUpId]) {
    const won = tournamentEngine.setMatchUpStatus({ outcome: { winningSide: 1 }, matchUpId, drawId, ...flags });
    expect(won.success).toBe(true);
  }
  return { drawId, matchUpId: dual.matchUpId, outcome: { matchUpStatus: WALKOVER, winningSide: 2 }, flags };
}

// a dual's winner replaced by the other team's walkover: that removal, then the replacement result
const CASES = ['removeDirectedParticipants', 'attemptToModifyScore'];

describe('a TEAM correction refused part-way returns its error with nothing written', () => {
  it.each(CASES)('a failed write at %s', (context) => {
    const { drawId, matchUpId, outcome, flags } = prepare();
    const before = recordNow();
    forced.context = context;

    let result: any;
    const notices = captureNotices(() => {
      result = tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId, ...flags });
    });

    expect(forced.hits, `${context} was reached by the correction`).toBeGreaterThan(0);
    expect(result?.error?.code).toEqual(FORCED_ERROR.code);
    expect(notices).toEqual([]);
    expect(recordNow()).toBe(before);
  });
});
