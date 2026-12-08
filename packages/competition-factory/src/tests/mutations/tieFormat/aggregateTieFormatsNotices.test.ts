import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const { COLLEGE_D3 } = tieFormatConstants;

afterEach(() => setSubscriptions({ subscriptions: {} }));

it("aggregateTieFormats names the matchUp's draw and structure in its notices", () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(COLLEGE_D3) }],
    policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
  });
  tournamentEngine.setState(tournamentRecord);

  const matchUp = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM] } }).matchUps![0];
  const added = tournamentEngine.addCollectionDefinition({
    collectionDefinition: {
      collectionName: 'Extra Singles',
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpType: SINGLES_MATCHUP,
      matchUpCount: 1,
      matchUpValue: 1,
    },
    matchUpId: matchUp.matchUpId,
    drawId,
  });
  expect(added.success).toEqual(true);

  const notices: { topic: string; payload: any }[] = [];
  const record = (topic: string) => (payloads: any[]) =>
    payloads.forEach((payload) => notices.push({ topic, payload }));
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: record(MODIFY_MATCHUP),
      [MODIFY_DRAW_DEFINITION]: record(MODIFY_DRAW_DEFINITION),
    },
  });

  const result = tournamentEngine.aggregateTieFormats();
  expect(result.addedCount).toBeGreaterThan(0);

  const matchUpNotices = notices.filter(
    ({ topic, payload }) => topic === MODIFY_MATCHUP && payload.matchUp.matchUpId === matchUp.matchUpId,
  );
  expect(matchUpNotices.length).toBeGreaterThan(0);
  for (const { payload } of matchUpNotices) {
    expect(payload.drawId).toEqual(drawId);
    expect(payload.structureId).toEqual(matchUp.structureId);
  }
  const drawNotices = notices.filter(
    ({ topic, payload }) => topic === MODIFY_DRAW_DEFINITION && payload.drawDefinition?.drawId === drawId,
  );
  expect(drawNotices.length).toBeGreaterThan(0);
});
