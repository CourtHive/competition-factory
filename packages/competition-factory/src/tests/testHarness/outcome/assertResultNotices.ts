import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { canonicalJson } from '@Tools/canonicalJson';
import { expect } from 'vitest';

// constants and types
import { UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import type { Tournament } from '@Types/tournamentTypes';

/** Determine which results changed independently from the stored records on either side of one public call. */
export function assertResultNotices(call: { recordBefore: string; record: string; notices: string[] }) {
  const results = (text: string) => {
    const record: Tournament = JSON.parse(text);
    return new Map(
      record.events?.flatMap(
        (event) =>
          event.drawDefinitions?.flatMap((drawDefinition) =>
            getMatchUpsMap({ drawDefinition }).drawMatchUps.map(
              (matchUp) =>
                [
                  matchUp.matchUpId,
                  [
                    matchUp.matchUpStatus,
                    matchUp.winningSide,
                    matchUp.score,
                    matchUp.matchUpStatusCode,
                    matchUp.sideStatusCodes,
                  ],
                ] as const,
            ),
          ) ?? [],
      ) ?? [],
    );
  };
  const before = results(call.recordBefore);
  const changed = [...results(call.record)]
    .filter(([id, result]) => canonicalJson(result) !== canonicalJson(before.get(id) ?? null))
    .map(([id]) => id);
  const delivered = call.notices
    .filter((notice) => notice.startsWith(UPDATE_INCONTEXT_MATCHUP + ' '))
    .map((notice) => {
      const payload = JSON.parse(notice.slice(UPDATE_INCONTEXT_MATCHUP.length + 1));
      expect(payload).toMatchObject({
        tournamentId: expect.any(String),
        eventId: expect.any(String),
        drawId: expect.any(String),
        structureId: expect.any(String),
      });
      return payload.inContextMatchUp.matchUpId;
    });
  expect(delivered.sort()).toEqual(changed.sort());
}
