import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { setSubscriptions } from '@Global/state/globalState';

import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';

// constants
import { SINGLES_MATCHUP, TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

/**
 * A REFUSED CALL TAKES NO HYDRATION (outcome v2 executor plan § 3.1.1 and § 3.6: even when hydration is
 * required for the subscriptions/notifications, it happens AFTER the mutation succeeds, so that it NEVER happens
 * when an ERROR is being returned). Under `v2` the view decides on the structural index, so a refusal the draw decides
 * is returned having asked for no in-context matchUp at all. Counted on the hydration exports, as the cost curve counts.
 */
const hydrations = vi.hoisted(() => ({ count: 0 }));
vi.mock('@Query/matchUps/drawMatchUps', async (importOriginal) => {
  const actual: any = await importOriginal();
  const counted =
    (original: (...args: any[]) => any) =>
    (...args: any[]) => {
      if (args[0]?.inContext || args[0]?.nextMatchUps) hydrations.count += 1;
      return original(...args);
    };
  return {
    ...actual,
    getAllDrawMatchUps: counted(actual.getAllDrawMatchUps),
    getDrawMatchUps: counted(actual.getDrawMatchUps),
  };
});

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

/** a round-2 matchUp with nobody in it, given a winner: refused because the draw says it has no participants */
function refusedCall(drawProfile: Record<string, unknown> = { drawSize: 8 }) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [drawProfile], setState: true });
  const { matchUpId } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { roundNumbers: [2], matchUpTypes: [SINGLES_MATCHUP, TEAM_MATCHUP] },
  }).matchUps[0];

  const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const notices: unknown[] = [];
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (payloads: unknown[]) => notices.push(...payloads),
      [MODIFY_DRAW_DEFINITION]: (payloads: unknown[]) => notices.push(...payloads),
    },
  });
  hydrations.count = 0;
  const result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: COMPLETED, winningSide: 1 },
    matchUpId,
    drawId,
  });
  expect(result.error).toEqual(INVALID_MATCHUP_STATUS);
  expect(result.context).toStrictEqual({ matchUpStatus: COMPLETED, requiredParticipants: false });
  expect(hydrations.count).toBe(0);
  expect(notices).toEqual([]);
  expect(tournamentEngine.getTournament().tournamentRecord).toStrictEqual(before);

  // Positive control for the counter, independent of how a refusal is decided.
  tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  expect(hydrations.count).toBeGreaterThan(0);
}

it('refuses an empty singles match without hydration', () => refusedCall());
it('refuses an empty team match without hydration', () => refusedCall({ drawSize: 4, eventType: TEAM_EVENT }));
