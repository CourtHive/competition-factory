import { POLICY_COMPETITION_PRESSURE } from '@Fixtures/policies/POLICY_COMPETITION_PRESSURE';
import { playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { expectStoredResult } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';

import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants

import { AD_HOC } from '@Constants/drawDefinitionConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';

// counts v1's matchUp writes on the stored record (`directionCounter.ts`: a write to a recorded call's copy is not one)
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { v1Writes } = await import('@Tests/testHarness/outcome/directionCounter');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

/** The same competition policy must update ratings and history after a native outcome. */
const MATCH_UP_FORMAT = 'SET1-S:6/TB7';
const won = (winningSide: 1 | 2) =>
  mocksEngine.generateOutcomeFromScoreString({ matchUpFormat: MATCH_UP_FORMAT, scoreString: '6-1', winningSide })
    .outcome;

/** an ad hoc draw under the pressure policy, its first round drawn, and the results entered before the call */
const competition = (before: (1 | 2)[], call: 1 | 2) => () => {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { idPrefix: 'P', participantsCount: 8 },
    drawProfiles: [
      {
        matchUpFormat: MATCH_UP_FORMAT,
        eventType: SINGLES_EVENT,
        automated: false,
        drawType: AD_HOC,
        drawSize: 8,
        drawId: 'd',
      },
    ],
    nonRandom: 1,
    setState: true,
  });
  tournamentEngine.attachPolicies({ drawId: 'd', policyDefinitions: POLICY_COMPETITION_PRESSURE });
  const participantIds = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);
  expect(tournamentEngine.initializeCompetitionState({ drawId: 'd', participantIds }).success).toEqual(true);
  const drawn: any = tournamentEngine.drawMatic({ drawId: 'd' });
  const { structureId } = tournamentEngine.getEvent({ drawId: 'd' }).drawDefinition.structures[0];
  tournamentEngine.addAdHocMatchUps({ matchUps: drawn.matchUps, structureId, drawId: 'd' });
  const { matchUpId } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { drawIds: ['d'] } }).matchUps[0];
  for (const winningSide of before)
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: won(winningSide) }).success).toEqual(
      true,
    );
  return { drawId: 'd', matchUpId, outcome: won(call) };
};

const states = (record: string) => {
  const draw = JSON.parse(record).events[0].drawDefinitions[0];
  return draw.competitionState ?? draw.extensions;
};

function expectRatings(record: string, matchUpId: string, winner: 1 | 2) {
  const match = expectStoredResult(record, matchUpId, won(winner));
  expect(match.updatedAt).toBe('2026-10-25T00:01:00.000Z');
  const ratings = states(record).participantStates;
  const sides = match.sides!;
  expect(sides).toHaveLength(2);
  for (const side of sides) {
    const wonMatch = side.sideNumber === winner;
    const standing = ratings[side.participantId!];
    expect(standing).toMatchObject({
      wins: wonMatch ? 1 : 0,
      losses: wonMatch ? 0 : 1,
      roundsPlayed: 1,
      totalPointsWon: wonMatch ? 6 : 1,
      totalPointsLost: wonMatch ? 1 : 6,
    });
    // Both players start level. Pressure is the share won minus the expected half.
    const delta = (wonMatch ? 6 : 1) / 7 - 0.5;
    expect(standing.pressureRating).toBeCloseTo(delta);
    expect(standing.ratingHistory).toHaveLength(1);
    expect(standing.ratingHistory[0].pressureDelta).toBeCloseTo(delta);
    expect(standing.ratingHistory[0].opponentParticipantId).toBe(sides.find((other) => other !== side)?.participantId);
  }
  expect(Object.values(ratings).filter((player: any) => player.roundsPlayed)).toHaveLength(2);
}

describe('native results under a per-matchUp competition policy', () => {
  it('a direct correction uses one instant for the result and ratings', () => {
    const call = prepareCall(competition([1], 2));
    setSubscriptions({ subscriptions: {} });

    const { prepared: tournamentRecord, params } = call;
    const event = tournamentRecord.events![0];
    const drawDefinition = event.drawDefinitions![0];
    const record = vi.spyOn(recording, 'recordWholeCall');
    const clock = vi.fn(() => '2026-10-25T00:01:00.000Z');
    setClock(clock);
    const result = setMatchUpStatus({
      ...params,
      matchUpId: String(params.matchUpId),
      tournamentRecord,
      drawDefinition,
      event,
    });

    expect(result.success).toBe(true);
    expect(record).not.toHaveBeenCalled();
    expect(clock).toHaveBeenCalledTimes(1);
    expectRatings(JSON.stringify(tournamentRecord), String(params.matchUpId), 2);
  });

  it.each([
    ['a first result', [], 1],
    ['a result entered again', [1], 1],
    ['a result corrected to the other side', [1], 2],
  ] as [string, (1 | 2)[], 1 | 2][])('%s', (_label, before, call) => {
    const prepared = prepareCall(competition(before, call));

    const record = vi.spyOn(recording, 'recordWholeCall');
    const native = playCall(prepared);
    expect(native.result.success).toBe(true);
    expect(native.v1Writes).toBe(0);
    expect(record).not.toHaveBeenCalled();
    expectRatings(native.record, String(prepared.params.matchUpId), call);
    assertResultNotices({ ...native, recordBefore: JSON.stringify(prepared.prepared) });
    if (before.at(-1) === call) expect(states(native.record)).toStrictEqual(states(JSON.stringify(prepared.prepared)));
  });
});
