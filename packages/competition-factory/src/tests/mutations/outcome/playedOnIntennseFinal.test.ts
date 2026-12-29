import { getTournamentRecords } from '@Global/state/globalState';

import { drawTypes, playTimedTeam, setupTimedPlayoff, timedScore } from './timedTeamPlayoff';
import { afterEach, describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPLETED, RETIRED, WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import type { MatchUp } from '@Types/tournamentTypes';

afterEach(() => {
  setClock();
});

describe.each(drawTypes)('%s', (drawType) => {
  it('preserves the played INTENNSE final when the seventh timed BOLT would reverse its semifinal winner', () => {
    setClock('2026-11-01T12:00:00Z');
    const { drawId, matches } = setupTimedPlayoff(drawType);
    const [semi, other, final] = matches();
    const set = (matchUp: MatchUp, outcome: Pick<MatchUp, 'winningSide' | 'matchUpStatus' | 'score'>) =>
      engine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome });
    expect(set(semi, { matchUpStatus: WALKOVER, winningSide: 1 }).success).toBe(true);
    playTimedTeam(drawId, other, 2);
    expect(set(final, { ...timedScore(final), matchUpStatus: RETIRED }).success).toBe(true);
    const lines = semi.tieMatchUps!;
    expect(lines).toHaveLength(7);
    for (const line of lines.slice(0, 6)) {
      expect(set(line, timedScore(line)).success).toBe(true);
      expect(line).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    }
    expect(semi.winningSide).toBe(1);
    expect(lines[6].winningSide).toBeUndefined();
    expect(final).toMatchObject({
      matchUpStatus: RETIRED,
      winningSide: 2,
      drawPositions: [semi.drawPositions![0], other.drawPositions![1]],
      score: { scoreStringSide1: '11-15' },
    });

    setClock('2026-11-01T12:01:00Z');

    expect(set(lines[6], timedScore(lines[6])).success).toBe(true);
    expect(lines[6].winningSide).toBe(2);
    expect(semi).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    const before = JSON.stringify(getTournamentRecords());
    const result = set(semi, { matchUpStatus: TO_BE_PLAYED });
    expect.soft(result.error?.code).toBe(RESULTS_DOWNSTREAM.code);
    expect(JSON.stringify(getTournamentRecords()) === before, 'exact tournament record after refusal').toBe(true);
  });
});
