import { setMatchUpState } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as exits from '@Mutate/matchUps/drawPositions/progressExitStatus';
import { vi } from 'vitest';

// Some comparison arms withhold the planner. Keep the reference
// writer for their nested exits too, leaving explicit writers alone.
export function usePreviousExitWriter() {
  const progress = exits.progressExitStatus;
  return vi
    .spyOn(exits, 'progressExitStatus')
    .mockImplementation((params) => progress({ ...params, write: params.write ?? setMatchUpState }));
}

export function withPreviousExitWriter<T>(play: () => T): T {
  const writer = usePreviousExitWriter();
  try {
    return play();
  } finally {
    writer.mockRestore();
  }
}
