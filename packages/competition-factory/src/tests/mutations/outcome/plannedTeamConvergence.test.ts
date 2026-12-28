import { withPreviousExitWriter } from '@Tests/testHarness/outcome/previousExitWriter';
import { expectPlayedParity, playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import * as planner from '@Mutate/matchUps/outcome/plan';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpStatusUnion, Tournament } from '@Types/tournamentTypes';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'removed-award';
const drawOf = (record: Tournament) => record.events![0].drawDefinitions![0];
const consolation = (record: Tournament) => drawOf(record).structures!.find((s) => s.structureName === 'Consolation')!;
const final = (record: Tournament) => matchUpsOf(consolation(record))!.at(-1)!;

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function setup(drawType: string) {
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
    drawProfiles: [
      {
        drawId,
        drawType,
        drawSize: 8,
        participantsCount: 5,
        eventType: TEAM,
        tieFormat: resolveTieFormat('COLLEGE_D3'),
      },
    ],
    nonRandom: 400101,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const main = drawOf(storedRecord()).structures!.find((s) => s.structureName === 'Main');
  return (round: number, position: number, matchUpStatus: MatchUpStatusUnion, winningSide?: number) => ({
    matchUpId: matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId,
    propagateExitStatus: drawType === FEED_IN_CHAMPIONSHIP,
    allowChangePropagation: false,
    outcome: { matchUpStatus, ...(winningSide && { winningSide }) },
    drawId,
  });
}

it.each([
  { status: DEFAULTED, stale: false },
  { status: WALKOVER, stale: false },
  { status: DEFAULTED, stale: true },
] as const)('ensures the landing dual on $status with a stale line-up = $stale', ({ status, stale }) => {
  const call = prepareCall(() => {
    const step = setup(FEED_IN_CHAMPIONSHIP);
    expect(engine.setMatchUpStatus(step(2, 1, WALKOVER, 1)).success).toBe(true);
    expect(engine.setMatchUpStatus(step(1, 3, DOUBLE_DEFAULT)).success).toBe(true);
    expect(engine.setMatchUpStatus(step(3, 1, IN_PROGRESS)).success).toBe(true);
    return step(3, 1, status, 2);
  });
  const before = final(call.prepared);
  expect(before.matchUpStatus).toBe(WALKOVER);
  if (stale) {
    // A correction emptied the seat but left the departed team's line-up behind.
    before.sides = [{ sideNumber: 1 }, { sideNumber: 2, lineUp: [{ participantId: 'departed' }] }];
  }
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const withheld = vi.spyOn(planner, 'planOutcome').mockReturnValue({ abstain: 'exit' });
  const reference = withPreviousExitWriter(() => playCall(call));
  withheld.mockRestore();
  expect(reference.result.success).toBe(true);
  expect(writer).toHaveBeenCalled();
  vi.clearAllMocks();

  const actual = playCall(call);
  expect(writer).not.toHaveBeenCalled();
  expect(whole).not.toHaveBeenCalled();
  expectPlayedParity(actual, reference);
  const record = storedRecord();
  const landing = final(record);
  expect(landing.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(landing.sides?.[0]).toMatchObject({ sideNumber: 1, drawPosition: 1, displaySideNumber: 1 });
  expect(landing.sides?.[1]).toStrictEqual({ sideNumber: 2 });
  const teamId = positionAssignmentsOf(consolation(record))!.find((a) => a.drawPosition === 1)?.participantId;
  const members = record.participants!.find((p) => p.participantId === teamId)!.individualParticipantIds!;
  const lineUp = landing.sides![0].lineUp!;
  expect(lineUp.length).toBeGreaterThan(0);
  for (const player of lineUp) expect(members).toContain(player.participantId);
});

it('clears the old winner key when a BYE sends an opponent on', () => {
  const call = prepareCall(() => {
    const step = setup(FIRST_MATCH_LOSER_CONSOLATION);
    expect(engine.setMatchUpStatus(step(1, 3, RETIRED, 1)).success).toBe(true);
    expect(engine.setMatchUpStatus(step(2, 2, IN_PROGRESS)).success).toBe(true);
    return step(2, 2, WALKOVER, 2);
  });
  // A prior correction can leave this key present on the dual beyond the BYE.
  final(call.prepared).winningSide = undefined;
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  expect(playCall(call).result.success).toBe(true);
  expect(writer).not.toHaveBeenCalled();
  expect(Object.hasOwn(final(storedRecord()), 'winningSide')).toBe(false);
});
