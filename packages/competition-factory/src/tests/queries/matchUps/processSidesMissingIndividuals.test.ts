import { processSides } from '@Query/matchUps/processSides';
import { describe, expect, it } from 'vitest';

// constants
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { DOUBLES } from '@Constants/matchUpTypes';

const counters = () => {
  const base = { walkoverWins: 0, defaultWins: 0, walkovers: 0, defaults: 0, losses: 0, wins: 0 };
  return { [DOUBLES]: { ...base }, ...base };
};
const entry = (participant) => ({
  counters: counters(),
  opponents: {},
  matchUps: {},
  events: {},
  draws: {},
  participant,
});

// A pair's individuals come from the record: one can be missing from the participant map (an individual removed
// from the record) or absent from the pair (a pair with one individual). Neither may throw or record an undefined id.
function processPair(individualParticipantIds: string[]) {
  const participantMap: any = {
    pair: entry({ participantId: 'pair', participantType: PAIR, individualParticipantIds }),
    opponent: entry({ participantId: 'opponent', participantType: INDIVIDUAL }),
    p1: entry({ participantId: 'p1', participantType: INDIVIDUAL }),
  };
  processSides({
    sides: [
      { participantId: 'pair', sideNumber: 1 },
      { participantId: 'opponent', sideNumber: 2 },
    ],
    withTeamMatchUps: true,
    matchUpType: DOUBLES,
    matchUpTieId: 'dual',
    withOpponents: true,
    withMatchUps: true,
    matchUpSides: [],
    withEvents: true,
    withDraws: true,
    tieWinningSide: 1,
    winningSide: 1,
    matchUpId: 'm1',
    participantMap,
    eventId: 'e1',
    drawId: 'd1',
  });
  return participantMap;
}

describe('processSides with a pair that is missing an individual', () => {
  it('skips an individual absent from the participant map', () => {
    const participantMap = processPair(['p1', 'ghost']);
    expect(participantMap.ghost).toBeUndefined();
    expect(participantMap.p1.counters.wins).toEqual(1);
    expect(participantMap.p1.counters[DOUBLES].wins).toEqual(1);
    expect(participantMap.p1.matchUps.dual.participantWon).toEqual(true);
    expect(participantMap.p1.draws.d1.drawId).toEqual('d1');
    expect(participantMap.p1.matchUps.m1.partnerParticipantIds).toEqual(['ghost']);
  });

  it('records no partner for a pair with one individual', () => {
    const participantMap = processPair(['p1']);
    expect(participantMap.p1.counters.wins).toEqual(1);
    expect(participantMap.p1.matchUps.m1.partnerParticipantIds).toBeUndefined();
    expect(participantMap.p1.draws.d1.partnerParticipantIds).toBeUndefined();
  });
});
