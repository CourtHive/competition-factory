import mocksEngine from '@Assemblies/engines/mock';
import scaleEngine from '@Engines/scaleEngine';
import { expect, it } from 'vitest';

// constants and types
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import type { PointAward } from '@Types/rankingTypes';

// A level list is read by position (level - 1), so a policy written as JSON fills a level that earns nothing with null.
it('reads a null level of a position award as a level the award does not name', () => {
  // a draw of an event profile is a flight: its awards are read with a flight number
  mocksEngine.generateTournamentRecord({
    tournamentAttributes: { startDate: '2026-03-01', endDate: '2026-03-08' },
    eventProfiles: [{ drawProfiles: [{ drawSize: 16 }] }],
    completeAllMatchUps: true,
    setState: true,
  });

  // side 1 always wins: the four quarterfinal losers (position 8) each won one match
  const qfLosers = (level: number) => {
    const awardProfile = { finishingPositionRanges: { 1: 100, 2: 60, 8: { level: [null, 40] } }, pointsPerWin: 10 };
    const result = scaleEngine.getTournamentPoints({
      policyDefinitions: { [POLICY_TYPE_RANKING_POINTS]: { awardProfiles: [awardProfile] } },
      level,
    });
    expect(result.success).toEqual(true);
    // the awards of every person, as the result lists them
    const awards = Object.values(result.personPoints ?? {}).flat() as Partial<PointAward>[];
    return awards.filter((award) => award.winCount === 1);
  };

  // level 2 names 40: the position award, with no per-win points on top
  const named = qfLosers(2);
  expect(named.length).toEqual(4);
  named.forEach((award) => expect(award.points).toEqual(40));

  // level 1 is null: no position award, so the win earns per-win points
  const unnamed = qfLosers(1);
  expect(unnamed.length).toEqual(4);
  unnamed.forEach((award) => {
    expect(award.positionPoints).toEqual(0);
    expect(award.points).toEqual(10);
  });
});
