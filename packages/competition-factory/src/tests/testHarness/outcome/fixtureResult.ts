import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieScoreSource } from '@Query/hierarchical/tieFormats/resolveTieScoreSource';
import { teamLineWins } from '@Tests/testHarness/teamByLines';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import engine from '@Engines/syncEngine';

// constants
import type { Side } from '@Types/tournamentTypes';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

export function attachTeamLineUps(drawId: string) {
  const result = generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true });
  if (!result.success) throw new Error(`Team line-ups: ${JSON.stringify(result.error)}`);
}

// Mixed fixtures use the same steps for individual matches, lines, exits and team wins.
// Only the last of these needs more than one call. Keep the outcome flags on each call.
type FixtureCall = {
  drawId: string;
  matchUpId: string;
  outcome: { winningSide?: number; matchUpStatus?: string; score?: unknown };
  disableAutoCalc?: boolean;
};

export function fixtureCalls<T extends FixtureCall>(params: T) {
  const { drawId, matchUpId, outcome, disableAutoCalc } = params;
  const { winningSide, matchUpStatus, score } = outcome ?? {};
  if (
    !winningSide ||
    (matchUpStatus && matchUpStatus !== COMPLETED) ||
    (score && typeof score === 'object' && 'overtime' in score) ||
    disableAutoCalc
  )
    return [params];
  const { drawDefinition, event } = engine.getEvent({ drawId });
  const { matchUp, structure } = findDrawMatchUp({ drawDefinition, matchUpId, inContext: false });
  if (
    !matchUp?.tieMatchUps?.length ||
    matchUp.disableAutoCalc ||
    resolveTieScoreSource({ drawDefinition, event, structure, matchUp }) === 'REPORTED'
  )
    return [params];
  // Requests against a missing opponent test the refusal on the team itself.
  const team = engine.findMatchUp({ drawId, matchUpId, inContext: true }).matchUp;
  if (team?.sides?.filter((side: Side) => side.participantId).length !== 2) return [params];
  return teamLineWins({ drawId, matchUpId, winningSide, correct: true }).map((call) => ({ ...params, ...call }));
}

// Each fixture step observes the actual result of the deciding call or the first refusal.
export function playFixtureResult<T extends FixtureCall>(params: T) {
  const [first, ...rest] = fixtureCalls(params);
  let result = engine.setMatchUpStatus(first);
  for (const call of rest) {
    if (!result.success) return result;
    result = engine.setMatchUpStatus(call);
  }
  return result;
}
