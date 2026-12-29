import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { defined } from '@Tests/helpers/defined';
import { storedRecord } from './objectGraph';
import { getTournamentRecords } from '@Global/state/globalState';
import { expect } from 'vitest';
import engine from '@Engines/syncEngine';

// constants
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

type Request = {
  drawId: string;
  matchUpId: string;
  outcome: { winningSide?: number; matchUpStatus?: string };
  disableAutoCalc?: boolean;
};

export function expectTeamWinnerRefused<T extends Request>(request: T) {
  const before = structuredClone(getTournamentRecords());
  const result = engine.setMatchUpStatus(request);
  expect(result).toMatchObject({
    error: INVALID_MATCHUP_STATUS,
    info: 'Automatic scoring takes the team winner from its lines. Disable automatic scoring to enter a winner by hand.',
  });
  expect(getTournamentRecords()).toStrictEqual(before);
}

// A fixture needing a declared winner first exercises the same request with
// automatic scoring, then puts the match into manual scoring explicitly.
export function enterManualWinner<T extends Request>(request: T) {
  const { matchUpId, drawId, outcome, disableAutoCalc } = request;
  if (!outcome.winningSide || (outcome.matchUpStatus && outcome.matchUpStatus !== COMPLETED) || disableAutoCalc)
    return engine.setMatchUpStatus(request);
  const { matchUp } = engine.findMatchUp({ matchUpId, drawId, inContext: false });
  if (!matchUp?.disableAutoCalc) expectTeamWinnerRefused(request);
  return engine.setMatchUpStatus({ ...request, disableAutoCalc: true });
}

// Some histories start from a record that already has a declared winner
// and no manual flag. Build its seats through the public manual operation,
// then model that imported input so subsequent lines can decide the match.
export function previouslyDeclaredWinner<T extends Request>(request: T) {
  const result = enterManualWinner(request);
  if (
    result.success &&
    !request.disableAutoCalc &&
    request.outcome.winningSide &&
    (!request.outcome.matchUpStatus || request.outcome.matchUpStatus === COMPLETED)
  ) {
    const drawDefinition = storedRecord()
      .events?.flatMap((e) => e.drawDefinitions ?? [])
      .find((d) => d.drawId === request.drawId);
    const match = defined(
      getMatchUpsMap({ drawDefinition }).drawMatchUps.find((m) => m.matchUpId === request.matchUpId),
    );
    expect(match.disableAutoCalc).toBe(true);
    delete match.disableAutoCalc;
  }
  return result;
}
