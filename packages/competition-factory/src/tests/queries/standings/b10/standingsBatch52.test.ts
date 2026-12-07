import { addPressureOrder } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { buildParticipantResults } from '@Query/matchUps/roundRobinTally/getParticipantResults';
import { getGroupOrder } from '@Query/matchUps/roundRobinTally/getGroupOrder';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { SINGLES } from '@Constants/eventConstants';

const BEST_OF_THREE = 'SET3-S:6/TB7';
const BEST_OF_FIVE = 'SET5-S:6/TB7';

/** one completed best-of-five matchUp from a round robin group, in context */
function bestOfFiveMatchUp(scoreString: string, winningSide: number) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 3,
        drawType: ROUND_ROBIN,
        eventType: SINGLES,
        matchUpFormat: BEST_OF_FIVE,
        outcomes: [{ drawPositions: [1, 2], scoreString, winningSide }],
      },
    ],
  });
  tournamentEngine.setState(tournamentRecord);
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const matchUp = matchUps.find((m) => m.winningSide);
  expect(matchUp.matchUpFormat).toEqual(BEST_OF_FIVE);
  return matchUp;
}

describe('sets share when a matchUp is played at a longer format than the group', () => {
  it('a straight-sets best-of-five win is a share of 1, not more', () => {
    const matchUp = bestOfFiveMatchUp('6-0 6-0 6-0', 1);
    const winnerId = matchUp.sides.find((side) => side.sideNumber === 1).participantId;
    const loserId = matchUp.sides.find((side) => side.sideNumber === 2).participantId;

    const result: any = tournamentEngine.tallyParticipantResults({
      matchUpFormat: BEST_OF_THREE,
      matchUps: [matchUp],
      perPlayer: 1,
    });
    expect(result.error).toBeUndefined();
    expect(result.participantResults[winnerId].setsWon).toEqual(3);
    expect(result.participantResults[winnerId].setsPct).toEqual(1);
    expect(result.participantResults[loserId].setsPct).toEqual(0);
  });

  it('a best-of-five loss winning two sets is two of the three sets winnable, not all of them', () => {
    const matchUp = bestOfFiveMatchUp('0-6 0-6 6-0 6-0 6-0', 1);
    const winnerId = matchUp.sides.find((side) => side.sideNumber === 1).participantId;
    const loserId = matchUp.sides.find((side) => side.sideNumber === 2).participantId;

    const result: any = tournamentEngine.tallyParticipantResults({
      matchUpFormat: BEST_OF_THREE,
      matchUps: [matchUp],
      perPlayer: 1,
    });
    expect(result.participantResults[loserId].setsWon).toEqual(2);
    expect(result.participantResults[loserId].setsPct).toEqual(0.667);
    expect(result.participantResults[winnerId].setsPct).toEqual(1);
  });

  it('a group played throughout at its own format keeps the expected-sets denominator', () => {
    const matchUp = bestOfFiveMatchUp('0-6 0-6 6-0 6-0 6-0', 1);
    const loserId = matchUp.sides.find((side) => side.sideNumber === 2).participantId;

    const result: any = tournamentEngine.tallyParticipantResults({
      matchUpFormat: BEST_OF_FIVE,
      matchUps: [matchUp],
      perPlayer: 1,
    });
    expect(result.participantResults[loserId].setsPct).toEqual(0.667);
  });
});

describe('group completion', () => {
  it('a participant expected to have results but absent from the ledger leaves the group incomplete', () => {
    const matchUp = bestOfFiveMatchUp('6-0 6-0 6-0', 1);
    const [idA, idB] = matchUp.sides.map((side) => side.participantId);
    const outcome: any = buildParticipantResults({ matchUps: [matchUp] });
    expect(Object.keys(outcome.participantResults).sort()).toEqual([idA, idB].sort());

    const result: any = getGroupOrder({
      participantResults: outcome.participantResults,
      expectedResults: { [idA]: 1, [idB]: 1, absent: 1 },
      matchUps: [matchUp],
      participantsCount: 3,
    });
    expect(result.groupOrder).toBeUndefined();
  });

  it('a group whose expected participants all have their results is complete', () => {
    const matchUp = bestOfFiveMatchUp('6-0 6-0 6-0', 1);
    const [idA, idB] = matchUp.sides.map((side) => side.participantId);
    const outcome: any = buildParticipantResults({ matchUps: [matchUp] });

    const result: any = getGroupOrder({
      participantResults: outcome.participantResults,
      expectedResults: { [idA]: 1, [idB]: 1 },
      matchUps: [matchUp],
      participantsCount: 2,
    });
    expect(result.groupOrder.length).toEqual(2);
  });
});

describe('pressure order', () => {
  const ledger = (order: string[]) => {
    const scores: Record<string, number[]> = { A: [0.5], B: [0.5], C: [0.5], D: [0.2], E: [0.9] };
    const participantResults: any = {};
    for (const id of order) participantResults[id] = { pressureScores: scores[id] };
    return participantResults;
  };

  it('equal average pressure shares a place, and the next value skips the places taken', () => {
    const participantResults = ledger(['A', 'B', 'C', 'D', 'E']);
    addPressureOrder({ participantResults });
    const places = Object.fromEntries(Object.entries<any>(participantResults).map(([id, r]) => [id, r.pressureOrder]));
    expect(places).toEqual({ E: 1, A: 2, B: 2, C: 2, D: 5 });
  });

  it('the places do not depend on the order of the ledger', () => {
    const forward = ledger(['A', 'B', 'C', 'D', 'E']);
    const reversed = ledger(['E', 'D', 'C', 'B', 'A']);
    addPressureOrder({ participantResults: forward });
    addPressureOrder({ participantResults: reversed });
    for (const id of ['A', 'B', 'C', 'D', 'E']) {
      expect(reversed[id].pressureOrder).toEqual(forward[id].pressureOrder);
    }
  });

  it('participants without pressure scores share the place for an average of 0', () => {
    const participantResults: any = { X: { pressureScores: [0.3] }, Y: {}, Z: { pressureScores: [] } };
    addPressureOrder({ participantResults });
    expect(participantResults.X.pressureOrder).toEqual(1);
    expect(participantResults.Y.pressureOrder).toEqual(2);
    expect(participantResults.Z.pressureOrder).toEqual(2);
  });
});
