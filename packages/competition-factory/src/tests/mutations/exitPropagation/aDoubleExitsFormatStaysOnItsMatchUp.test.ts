import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

/**
 * A format submitted with a double exit belongs to the matchUp the call names. The cascade writes other matchUps (the
 * produced exit in the next round, awarded to the paired feeder's winner; a BYE or an exit across a loser link) and must
 * not carry the format onto them.
 */
const matchUpFormat = 'SET1-S:4/TB7';
const drawId = 'double-exit-format';

describe.each([
  [SINGLE_ELIMINATION, DOUBLE_WALKOVER],
  [SINGLE_ELIMINATION, DOUBLE_DEFAULT],
  [FEED_IN_CHAMPIONSHIP, DOUBLE_WALKOVER],
  [FEED_IN_CHAMPIONSHIP, DOUBLE_DEFAULT],
])('%s, %s entered with a format', (drawType, matchUpStatus) => {
  it.each([
    ['alone', {}],
    ['with side reasons', { sideStatusCodes: { 1: 'W1', 2: 'W2' } }],
  ])('writes the format on the entered matchUp and on no other, %s', (_, reasons) => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawSize: 16, drawId }],
      setState: true,
    });
    const first = tournamentEngine
      .allDrawMatchUps({ drawId })
      .matchUps.find(
        (matchUp: any) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1 && matchUp.winnerMatchUpId,
      );
    // the paired feeder is won first, so the double exit's produced exit is awarded to its winner as it is written
    const paired = tournamentEngine
      .allDrawMatchUps({ drawId })
      .matchUps.find(
        (matchUp: any) => matchUp.winnerMatchUpId === first.winnerMatchUpId && matchUp.matchUpId !== first.matchUpId,
      );
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 1 });
    expect(tournamentEngine.setMatchUpStatus({ matchUpId: paired.matchUpId, outcome, drawId }).success).toEqual(true);

    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus, ...reasons },
      matchUpId: first.matchUpId,
      matchUpFormat,
      drawId,
    });
    expect(result.success).toEqual(true);

    const stored = tournamentEngine.allDrawMatchUps({ drawId, inContext: false }).matchUps;
    const entered = stored.find((matchUp: any) => matchUp.matchUpId === first.matchUpId);
    expect(entered.matchUpStatus).toEqual(matchUpStatus);
    expect(entered.matchUpFormat).toEqual(matchUpFormat);

    // CONTROL: the cascade did write the next matchUp
    const produced = stored.find((matchUp: any) => matchUp.matchUpId === first.winnerMatchUpId);
    expect(produced.matchUpStatus).toEqual(matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER);
    expect(produced.winningSide).toBeDefined();

    const others = stored.filter((matchUp: any) => matchUp.matchUpId !== first.matchUpId && matchUp.matchUpFormat);
    expect(others.map((matchUp: any) => matchUp.matchUpId)).toEqual([]);
  });
});
