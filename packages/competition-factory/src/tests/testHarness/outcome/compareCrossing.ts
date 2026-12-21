import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { playCall, type RecordedCall } from './recordedCallHarness';
import { withoutWinnerArrivals } from './withoutWinnerArrivals';
import * as overlay from '@Mutate/matchUps/outcome/overlay';
import { assertResultNotices } from './assertResultNotices';
import { objectGraph, storedRecord } from './objectGraph';
import { expectReturnParity } from './returnParity';
import { drawInvariants } from './drawInvariants';
import { expect, vi } from 'vitest';

// constants and types
import type { Tournament } from '@Types/tournamentTypes';

// A direct placement does not stamp a provisional BYE and then retract
// it. Keep every own key and alias except the extra stamps and blank
// scores the old writer manufactured. Prior blanks must still agree.
function graph(record: Tournament, prepared: Tournament, reference = false) {
  const matches = (r: Tournament) =>
    (r.events ?? []).flatMap(
      (e) => e.drawDefinitions?.flatMap((d) => d.structures?.flatMap((s) => matchUpsOf(s) ?? []) ?? []) ?? [],
    );
  const before = new Map(matches(prepared).map((m) => [m.matchUpId, m.score]));
  for (const event of record.events ?? []) {
    for (const draw of event.drawDefinitions ?? []) {
      for (const structure of draw.structures ?? []) delete structure.updatedAt;
    }
  }
  for (const m of matches(record)) {
    delete m.updatedAt;
    if (m.schedule?.scoredTime) delete m.schedule.scoredTime;
    if (
      !before.get(m.matchUpId) &&
      m.score?.scoreStringSide1 === '' &&
      m.score.scoreStringSide2 === '' &&
      Object.keys(m.score).length === 2
    ) {
      expect(reference, m.matchUpId).toBe(true);
      delete m.score;
    }
  }
  return objectGraph(record);
}

// The linked writer also used to blank a score at the source and stamp
// provisional seats. Verify the stored graph and delivery independently
// when the two paths differ, including any own key holding undefined.
export function assertDirectAward(
  prepared: Tournament,
  previous: Tournament,
  actual: { recordings: number; notices: [string, unknown, string][] },
  context: string,
) {
  const current = storedRecord();
  expect(actual.recordings, context).toBe(0);
  expect(drawInvariants(current, prepared), context).toEqual([]);
  expect(graph(structuredClone(current), prepared), context).toStrictEqual(graph(previous, prepared, true));
  const notices = actual.notices.flatMap(([topic, , json]) =>
    (JSON.parse(json) as unknown[]).map((payload) => topic + ' ' + JSON.stringify(payload)),
  );
  assertResultNotices({ recordBefore: JSON.stringify(prepared), record: JSON.stringify(current), notices });
}

export function compareCrossing(call: RecordedCall, context?: string) {
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const fold = vi.spyOn(overlay, 'createWorkingView');
  try {
    const reference = withoutWinnerArrivals(() => playCall(call));
    const previous = structuredClone(storedRecord());
    const recorded = whole.mock.calls.length;
    whole.mockClear();
    fold.mockClear();
    const own = playCall(call);
    expect(whole, context).not.toHaveBeenCalled();
    expect(own.result.success, context).toBe(true);
    expectReturnParity(own, reference, context);
    expect(own.arrayStack, context).toBe(reference.arrayStack);
    const current = storedRecord();
    expect(drawInvariants(current, call.prepared), context).toEqual([]);
    if (recorded) {
      expect(graph(structuredClone(current), call.prepared), context).toStrictEqual(
        graph(previous, call.prepared, true),
      );
    } else {
      // Existing native programs outside the resolver still agree exactly.
      expect(own.graph, context).toStrictEqual(reference.graph);
      expect(own.notices, context).toStrictEqual(reference.notices);
    }
    assertResultNotices({ ...own, recordBefore: JSON.stringify(call.prepared) });
    return { recorded, folds: fold.mock.calls.length };
  } finally {
    fold.mockRestore();
    whole.mockRestore();
  }
}
