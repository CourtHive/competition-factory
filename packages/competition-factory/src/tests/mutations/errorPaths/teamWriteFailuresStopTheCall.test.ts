import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DOUBLE_DEFAULT } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A FAILED WRITE UNDER A TEAM DUAL ENDS THE CALL THERE.
 *
 * Two writers under a dual carried on past a failure:
 *
 * - removing what a line directed retallied the dual and, when that retally failed, went on to withdraw the line's
 *   placements and let the call retally a second time before the error surfaced;
 * - setting a line's status retallied the dual even when the line's own write had failed.
 *
 * Each failure is forced at the `modifyMatchUpScore` site its `context` names (fault injection, as in
 * `cascadeWriteErrorsReachTheCaller.test.ts`). Every write context is recorded, so each case asserts the forced write
 * happened exactly once and was the call's last write: the error is returned, the record is unchanged and no notice is
 * emitted.
 */

const forced = vi.hoisted(() => ({ context: undefined as string | undefined, writes: [] as string[] }));
const FORCED_ERROR = { code: 'ERR_FORCED', message: 'forced by the test' };

vi.mock('@Mutate/matchUps/score/modifyMatchUpScore', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    modifyMatchUpScore: (params: any) => {
      forced.writes.push(params?.context);
      if (forced.context && params?.context === forced.context) return { error: FORCED_ERROR };
      return actual.modifyMatchUpScore(params);
    },
  };
});

beforeEach(() => {
  forced.context = undefined;
  forced.writes = [];
});

afterEach(() => {
  setSubscriptions({});
});

const recordNow = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
const matchUps = (drawId: string): any[] =>
  tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];

/** A TEAM draw whose first dual is decided by its lines; returns the dual's first line. */
/** A dual won by its first side on every line. Counted in sets, its tally still reads the score of a defaulted line. */
function decidedDual(drawType: string, countsSets = false) {
  const resolved = resolveTieFormat(DOMINANT_DUO);
  const collectionDefinitions = resolved?.collectionDefinitions.map(({ matchUpValue, ...rest }) => ({
    ...rest,
    ...(countsSets ? { setValue: 1 } : { matchUpValue }),
  }));
  const tieFormat = {
    ...resolved,
    collectionDefinitions,
    ...(countsSets && { winCriteria: { aggregateValue: true } }),
  };
  const drawId = 'team-write-failure';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, eventType: TEAM, tieFormat }],
    nonRandom: 300001,
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  const dual = matchUps(drawId).find((m) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 1);
  const lines = matchUps(drawId).filter((m) => m.matchUpTieId === dual.matchUpId);
  for (const line of lines) {
    const scoreString = line.matchUpFormat.startsWith('SET3') ? '6-1 6-1' : '8-1';
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString, winningSide: 1 });
    const decided = tournamentEngine.setMatchUpStatus({
      outcome: countsSets ? outcome : { winningSide: 1 },
      matchUpId: line.matchUpId,
      drawId,
    });
    expect(decided.success).toBe(true);
  }
  return { drawId, matchUpId: lines[0].matchUpId };
}

function refusedOnce(context: string, call: () => any) {
  const before = recordNow();
  forced.context = context;
  forced.writes = [];

  let result: any;
  const notices = captureNotices(() => {
    result = call();
  });

  expect(forced.writes.filter((write) => write === context)).toHaveLength(1);
  expect(forced.writes.at(-1), 'the forced write is the last write').toEqual(context);
  expect(result?.error?.code).toEqual(FORCED_ERROR.code);
  expect(notices).toEqual([]);
  expect(recordNow()).toBe(before);
}

it('a failed retally while a corrected line is removed ends the correction', () => {
  const { drawId, matchUpId } = decidedDual(FIRST_MATCH_LOSER_CONSOLATION);
  refusedOnce('updateTieMatchUpScore', () =>
    tournamentEngine.setMatchUpStatus({ matchUpId, outcome: { winningSide: 2 }, drawId }),
  );
});

it.each([FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION])(
  '%s: a failed line status write is not followed by a retally of its dual',
  (drawType) => {
    const { drawId, matchUpId } = decidedDual(drawType, true);
    refusedOnce('scoreModification', () =>
      tournamentEngine.setMatchUpStatus({ matchUpId, outcome: { matchUpStatus: DOUBLE_DEFAULT }, drawId }),
    );
  },
);
