import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { SINGLES } from '@Constants/matchUpTypes';

afterEach(() => setSubscriptions({ subscriptions: {} }));

function captureModifyMatchUp() {
  const notices: any[] = [];
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: (payloads: any[]) => notices.push(...(payloads ?? [])) } });
  return notices;
}

const outcome = { score: { scoreStringSide1: '6-1 6-1', scoreStringSide2: '1-6 1-6' }, winningSide: 1 };

it.each([
  ['a matchUp', {}],
  ['a TEAM line (a tieMatchUp)', { eventType: TEAM_EVENT }],
  ['a round robin group matchUp', { drawType: ROUND_ROBIN }],
  ['a TEAM line in a round robin group', { drawType: ROUND_ROBIN, eventType: TEAM_EVENT }],
])('setDelegatedOutcome on %s names the structure it lives in', (_label, profile) => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, ...profile } as any], setState: true });

  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const target: any = (profile as any).eventType
    ? matchUps.find(({ matchUpType }) => matchUpType === SINGLES)
    : matchUps.find(({ roundNumber }) => roundNumber === 1);
  expect(target.structureId).toBeDefined();

  const notices = captureModifyMatchUp();
  const result: any = tournamentEngine.setDelegatedOutcome({ matchUpId: target.matchUpId, outcome, drawId });
  expect(result.success).toEqual(true);

  const notice = notices.find((payload) => payload.matchUp?.matchUpId === target.matchUpId);
  expect(notice.structureId).toEqual(target.structureId);
});
