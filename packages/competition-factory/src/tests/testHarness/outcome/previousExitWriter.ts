import * as exits from '@Mutate/matchUps/drawPositions/progressExitStatus';
import * as decision from '@Mutate/matchUps/outcome/decide';
import * as state from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { expect, it, vi } from 'vitest';

// Some comparison arms withhold the planner. Keep the reference
// writer for their nested exits too, leaving explicit writers alone.
export function usePreviousExitWriter() {
  const progress = exits.progressExitStatus;
  return vi
    .spyOn(exits, 'progressExitStatus')
    .mockImplementation((params) => progress({ ...params, write: params.write ?? state.setMatchUpState }));
}

export function withPreviousExitWriter<T>(play: () => T): T {
  const writer = usePreviousExitWriter();
  try {
    return play();
  } finally {
    writer.mockRestore();
  }
}

// Keep the same independent checks on both paths while callers can
// still fall back. Retire the control with the previous writer.
export function itWithBothExitWriters(name: string, check: () => void) {
  it(name, check);
  it(`previous writer: ${name}`, () => {
    const bypass = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const writer = vi.spyOn(state, 'setMatchUpState');
    try {
      withPreviousExitWriter(check);
      expect(writer).toHaveBeenCalled();
    } finally {
      writer.mockRestore();
      bypass.mockRestore();
    }
  });
}
