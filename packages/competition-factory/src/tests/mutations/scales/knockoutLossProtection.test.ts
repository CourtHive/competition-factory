import { POLICY_RATINGS_DEFAULT } from '@Fixtures/policies/POLICY_RATINGS_DEFAULT';
import { ratedResultOf } from '@Query/scales/ratedResult';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import scaleEngine from '@Engines/scaleEngine';
import { expect, it } from 'vitest';

// constants and types
import { POLICY_TYPE_RATINGS } from '@Constants/policyConstants';
import type { RatingsPolicy } from '@Types/ratingsPolicyTypes';
import {
  AD_HOC,
  COMPASS,
  CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  PLAY_OFF,
  QUALIFYING,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

const DEFAULT = POLICY_RATINGS_DEFAULT[POLICY_TYPE_RATINGS] as RatingsPolicy;
const PROTECTED: RatingsPolicy = { ...DEFAULT, protections: ['KNOCKOUT_LOSS_PROTECTION'] };

// whether each decided matchUp's loss would be protected, by stage and whether it is a round robin group's
function protectionByPlace(drawProfile: Record<string, unknown>, policy: RatingsPolicy = PROTECTED) {
  mocksEngine.generateTournamentRecord({ drawProfiles: [drawProfile], completeAllMatchUps: true, setState: true });
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const byPlace: Record<string, Set<boolean>> = {};
  for (const matchUp of matchUps) {
    const rated = ratedResultOf(matchUp, policy);
    if (!rated || !matchUp.winningSide) continue;
    const place = `${matchUp.stage}${matchUp.isRoundRobin ? ':group' : ''}`;
    (byPlace[place] ??= new Set()).add(rated.protectLosses);
  }
  return Object.fromEntries(Object.entries(byPlace).map(([place, values]) => [place, [...values]]));
}

it('protects a knock-out loss in a group-plus-knock-out draw: the PLAY_OFF rounds, not the groups', () => {
  // the shape of a final competition such as a World Cup; its knock-out rounds are PLAY_OFF, which a MAIN-only reading
  // of knock-out never protected
  expect(protectionByPlace({ drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 16 })).toEqual({
    [`${MAIN}:group`]: [false],
    [PLAY_OFF]: [true],
  });
});

it('protects every structure of an elimination draw, whatever its stage', () => {
  expect(protectionByPlace({ drawType: COMPASS, drawSize: 16 })).toEqual({ [MAIN]: [true], [PLAY_OFF]: [true] });
  expect(protectionByPlace({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16 })).toEqual({
    [MAIN]: [true],
    [CONSOLATION]: [true],
  });
});

it('does not protect a qualifying loss', () => {
  const qualifying = protectionByPlace({
    drawSize: 32,
    qualifyingProfiles: [{ structureProfiles: [{ qualifyingPositions: 4, drawSize: 16 }] }],
  });
  expect(qualifying).toEqual({ [QUALIFYING]: [false], [MAIN]: [true] });
});

it('does not protect an ad hoc round: it has no bracket', () => {
  expect(protectionByPlace({ drawType: AD_HOC, drawSize: 8, automated: true, roundsCount: 2 })).toEqual({
    [MAIN]: [false],
  });
});

it('protects nothing without the protection in the policy', () => {
  expect(protectionByPlace({ drawType: COMPASS, drawSize: 16 }, DEFAULT)).toEqual({
    [MAIN]: [false],
    [PLAY_OFF]: [false],
  });
});

it('keeps the loser of a PLAY_OFF knock-out match at their rating, and rates the winner as without it', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 16 }],
    completeAllMatchUps: true,
    setState: true,
  });
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const knockout = matchUps.find((m: any) => m.stage === PLAY_OFF && m.winningSide && m.roundNumber === 1);
  expect(knockout).toBeDefined();

  const valueOf = (item: any) =>
    typeof item?.scaleValue === 'object' ? Object.values(item.scaleValue)[0] : item?.scaleValue;
  const rate = (ratingsPolicy: RatingsPolicy) => {
    const result: any = scaleEngine.generateDynamicRatings({ matchUpIds: [knockout.matchUpId], ratingsPolicy });
    expect(result.success).toEqual(true);
    return result.modifiedScaleValues;
  };
  const winnerId = knockout.sides.find((s: any) => s.sideNumber === knockout.winningSide).participantId;
  const loserId = knockout.sides.find((s: any) => s.sideNumber !== knockout.winningSide).participantId;

  const unprotected = rate(DEFAULT);
  const protectedRun = rate(PROTECTED);

  expect(valueOf(protectedRun[loserId])).toBeGreaterThan(valueOf(unprotected[loserId]) as number);
  expect(valueOf(protectedRun[winnerId])).toEqual(valueOf(unprotected[winnerId]));
});
