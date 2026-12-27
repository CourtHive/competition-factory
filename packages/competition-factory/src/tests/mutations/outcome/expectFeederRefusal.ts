import { captureNotices } from '../notifications/noticeConformance/harness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import engine from '@Engines/syncEngine';
import { expect, vi } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

export function expectFeederRefusal(params: Record<string, unknown>, receiverId: string, feederIds: string[]) {
  const before = structuredClone(storedRecord());
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const old = vi.spyOn(writer, 'setMatchUpState');
  try {
    for (const force of [false, true]) {
      const notices = captureNotices(() => {
        const { stack: _stack, ...answer } = engine.setMatchUpStatus({ ...params, force });
        expect(answer).toStrictEqual({
          error: INVALID_VALUES,
          info: `The receiving feeder for matchUp ${receiverId} cannot be verified. Incoming feeders: ${feederIds.toSorted().join(', ')}.`,
        });
      });
      expect(notices).toStrictEqual([]);
      expect(storedRecord()).toStrictEqual(before);
    }
    expect(recorder.mock.calls).toHaveLength(0);
    expect(old.mock.calls).toHaveLength(0);
  } finally {
    recorder.mockRestore();
    old.mockRestore();
  }
}
