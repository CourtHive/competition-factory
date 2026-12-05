import { getScoreComponents } from '@Query/matchUp/scoreComponents';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_COMPETITIVE_BANDS, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { COMPETITIVE, DECISIVE, ROUTINE } from '@Constants/statsConstants';
import { COMPETITIVENESS_REPORT } from '@Constants/reportConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

// a spread is a percentage (0-100), so these bands put every played matchUp in one band
const bandsPolicy = (DECISIVE_MAX: number, ROUTINE_MAX: number) => ({
  [POLICY_TYPE_COMPETITIVE_BANDS]: { profileBands: { [DECISIVE]: DECISIVE_MAX, [ROUTINE]: ROUTINE_MAX } },
});
const ALL_COMPETITIVE = bandsPolicy(-1, -1);
const ALL_ROUTINE = bandsPolicy(-1, 100);
const ALL_DECISIVE = bandsPolicy(100, 100);

// three events: the draw's policy, the event's policy, the tournament's policy
function setup() {
  const {
    eventIds: [drawScopedEventId, eventScopedEventId, tournamentScopedEventId],
    drawIds: [drawScopedDrawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }, { drawSize: 8 }, { drawSize: 8 }],
    completeAllMatchUps: true,
    setState: true,
  });

  expect(tournamentEngine.attachPolicies({ policyDefinitions: ALL_COMPETITIVE }).success).toEqual(true);
  for (const eventId of [drawScopedEventId, eventScopedEventId]) {
    expect(tournamentEngine.attachPolicies({ policyDefinitions: ALL_ROUTINE, eventId }).success).toEqual(true);
  }
  const drawAttach = tournamentEngine.attachPolicies({ policyDefinitions: ALL_DECISIVE, drawId: drawScopedDrawId });
  expect(drawAttach.success).toEqual(true);

  return {
    [drawScopedEventId]: DECISIVE,
    [eventScopedEventId]: ROUTINE,
    [tournamentScopedEventId]: COMPETITIVE,
  };
}

const played = (matchUp) => matchUp.winningSide && getScoreComponents({ score: matchUp.score }).games.some(Boolean);

describe('competitive bands resolve the same way on every path: draw > event > tournament', () => {
  it('labels inContext matchUps by the policy where they sit', () => {
    const expected = setup();
    const matchUps = tournamentEngine
      .allTournamentMatchUps({ contextProfile: { withCompetitiveness: true } })
      .matchUps.filter(played);
    expect(matchUps.length).toBeGreaterThan(0);
    for (const matchUp of matchUps) {
      expect(matchUp.competitiveProfile.competitiveness).toEqual(expected[matchUp.eventId]);
    }

    // the event and draw queries agree
    for (const eventId of Object.keys(expected)) {
      const eventMatchUps = tournamentEngine
        .allEventMatchUps({ contextProfile: { withCompetitiveness: true }, inContext: true, eventId })
        .matchUps.filter(played);
      for (const matchUp of eventMatchUps) {
        expect(matchUp.competitiveProfile.competitiveness).toEqual(expected[eventId]);
      }
    }
  });

  it('labels matchUps that are not inContext the same way', () => {
    const expected = setup();
    const inContext = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps;
    const eventOf = Object.fromEntries(inContext.map((matchUp) => [matchUp.matchUpId, matchUp.eventId]));
    const matchUps = tournamentEngine
      .allTournamentMatchUps({ contextProfile: { withCompetitiveness: true }, inContext: false })
      .matchUps.filter(played);
    expect(matchUps.length).toBeGreaterThan(0);
    for (const matchUp of matchUps) {
      expect(matchUp.competitiveProfile.competitiveness).toEqual(expected[eventOf[matchUp.matchUpId]]);
    }
  });

  it('getMatchUpCompetitiveProfile, getMatchUpsStats and the competitiveness report agree', () => {
    const expected = setup();
    const matchUps = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps.filter(played);

    for (const matchUp of matchUps) {
      const profile = tournamentEngine.getMatchUpCompetitiveProfile({ matchUp });
      expect(profile.competitiveness).toEqual(expected[matchUp.eventId]);
    }

    for (const eventId of Object.keys(expected)) {
      const eventMatchUps = matchUps.filter((matchUp) => matchUp.eventId === eventId);
      const { competitiveBands } = tournamentEngine.getMatchUpsStats({ matchUps: eventMatchUps });
      expect(competitiveBands[expected[eventId]]).toEqual(100);
    }

    const report = tournamentEngine.generateReport({ reportId: COMPETITIVENESS_REPORT });
    const rows = report.rows.filter((row) => row.pctSpread !== '');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.competitiveness).toEqual(expected[row.eventId]);
    }
  });

  it('a passed policy is ahead of every attached one', () => {
    setup();
    const matchUps = tournamentEngine
      .allTournamentMatchUps({ contextProfile: { withCompetitiveness: true }, policyDefinitions: ALL_COMPETITIVE })
      .matchUps.filter(played);
    expect(matchUps.length).toBeGreaterThan(0);
    for (const matchUp of matchUps) {
      expect(matchUp.competitiveProfile.competitiveness).toEqual(COMPETITIVE);
    }
  });

  it('getParticipantStats bands by the event policy', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
      drawProfiles: [{ eventType: TEAM_EVENT, drawSize: 4 }],
      completeAllMatchUps: true,
      setState: true,
    });
    tournamentEngine.attachPolicies({ policyDefinitions: ALL_COMPETITIVE });
    tournamentEngine.attachPolicies({ policyDefinitions: ALL_ROUTINE, eventId });

    const { allParticipantStats } = tournamentEngine.getParticipantStats({ withCompetitiveProfiles: true });
    const bands = new Set(allParticipantStats.flatMap((stats) => Object.keys(stats.competitiveness)));
    expect([...bands]).toEqual([ROUTINE.toLowerCase()]);
  });

  it('a nearer policy without profileBands does not hide a farther one that has them', () => {
    // found by a documentation check: an event policy carrying only deltaBands sent every matchUp to the default bands
    const {
      eventIds: [eventId],
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });
    const signedOnly = { [POLICY_TYPE_COMPETITIVE_BANDS]: { deltaBands: [{ key: 'DOWN', max: 0 }, { key: 'UP' }] } };
    expect(tournamentEngine.attachPolicies({ policyDefinitions: ALL_COMPETITIVE }).success).toEqual(true);
    expect(tournamentEngine.attachPolicies({ policyDefinitions: signedOnly, eventId }).success).toEqual(true);
    expect(tournamentEngine.attachPolicies({ policyDefinitions: signedOnly, drawId }).success).toEqual(true);

    const matchUps = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps.filter(played);
    expect(matchUps.length).toBeGreaterThan(0);
    for (const matchUp of matchUps) {
      expect(tournamentEngine.getMatchUpCompetitiveProfile({ matchUp }).competitiveness).toEqual(COMPETITIVE);
    }
    const { competitiveBands } = tournamentEngine.getMatchUpsStats({ matchUps });
    expect(competitiveBands[COMPETITIVE]).toEqual(100);

    for (const inContext of [true, false]) {
      const profiled = tournamentEngine
        .allTournamentMatchUps({ contextProfile: { withCompetitiveness: true }, inContext })
        .matchUps.filter(played);
      expect(profiled.length).toBeGreaterThan(0);
      for (const matchUp of profiled) expect(matchUp.competitiveProfile.competitiveness).toEqual(COMPETITIVE);
    }

    // a passed policy without profileBands also falls through to the attached ones
    const passed = tournamentEngine.getMatchUpCompetitiveProfile({
      matchUp: matchUps[0],
      policyDefinitions: signedOnly,
    });
    expect(passed.competitiveness).toEqual(COMPETITIVE);
  });
});
