import { describeViolations, getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { clearOutcome } from '@Tests/testHarness/exitPropagation/transitions';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { CLEAR_SCORE, EXIT, SCORE } from '@Constants/matchUpActionConstants';
import { FEED_IN, LUCKY_DRAW } from '@Constants/drawDefinitionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * **An offered EXIT on a fed seat succeeds.** Found by randomized testing.
 *
 * FEED_IN places some entrants directly into a later round. Such a participant waits on a FED SEAT that no matchUp
 * delivers, and `matchUpActions` offers `EXIT` there before the opponent arrives, as it does for any lone occupant.
 * The write keyed the exit's receipt by the feeder that delivered the exiting participant, and a fed seat has none,
 * so it fell back to a side-numbered key, which every 8.x write refuses as unmigrated: the offered payload was
 * refused with `ERR_INVALID_VALUES` and nothing written. The receipt is now keyed by the fed seat's draw position.
 *
 * The contract, for every offered choice: offered implies the call with its own payload succeeds, refused implies the
 * record is byte-identical and no notice was sent, and the draw's invariants hold after every step.
 */
const drawId = 'd';
const TOPICS = Object.values(topicConstants);

let notices: string[] = [];
function listen() {
  notices = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])),
  });
}

const record = () => JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));
const all = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
const at = (roundNumber: number, roundPosition: number) =>
  all().find((m: any) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);
const actionsOf = (matchUpId: string) =>
  (tournamentEngine.matchUpActions({ drawId, matchUpId }).validActions ?? []) as any[];

function expectInvariants() {
  const drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
  const inconsistencies = getDrawInconsistencies({ drawDefinition }).inconsistencies ?? [];
  expect(inconsistencies.map((issue: any) => issue.issueType)).toEqual([]);
  const violations = getInvariantViolations({ matchUps: all(), drawDefinition });
  expect(describeViolations(violations)).toEqual('');
}

/** call a method; a refusal must leave the record byte-identical and send nothing */
function call(method: string, params: any) {
  const before = record();
  listen();
  const result: any = tournamentEngine[method]({ ...params });
  if (result.error) {
    expect(record()).toEqual(before);
    expect(notices).toEqual([]);
  }
  expectInvariants();
  return result;
}

/** the census fixture: FEED_IN 12 with 9 entrants, whose R2 M3 holds a fed entrant awaiting R1 M3's winner */
function fedSeatDraw(nonRandom = 1828) {
  setSubscriptions({});
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawType: FEED_IN,
        participantsCount: 9,
        alternatesCount: 2,
        automated: true,
        drawSize: 12,
        drawId,
      },
    ],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    setState: true,
    nonRandom,
  });
  expect(result.success).toEqual(true);
}

describe('an EXIT on a fed seat before the opponent arrives', () => {
  it.each([WALKOVER, DEFAULTED])('the offered %s succeeds, waits, and is taken by the arrival', (matchUpStatus) => {
    fedSeatDraw();
    const lone = at(2, 3);
    const present = lone.sides.find((side: any) => side.participantId);
    expect(lone.drawPositions.filter(Boolean)).toEqual([present.drawPosition]);
    // no matchUp delivers the present participant: the seat is fed
    expect(
      all().some((m: any) => m.winnerMatchUpId === lone.matchUpId && m.drawPositions.includes(present.drawPosition)),
    ).toEqual(false);

    const exit = actionsOf(lone.matchUpId).find((action) => action.type === EXIT);
    expect(exit.payload.exitingParticipantId).toEqual(present.participantId);
    expect(exit.payload.matchUpStatuses).toContain(matchUpStatus);

    const { drawId: payloadDrawId, matchUpId, outcome } = exit.payload;
    let result = call('setMatchUpStatus', {
      outcome: { ...outcome, matchUpStatus },
      drawId: payloadDrawId,
      matchUpId,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
    expect(notices.length).toBeGreaterThan(0);

    // pending: recorded with no winner, the exit read on the present participant's side
    let pending = at(2, 3);
    expect(pending.matchUpStatus).toEqual(matchUpStatus);
    expect(pending.winningSide).toBeUndefined();
    expect(pending.sideExitProvenance?.[present.sideNumber]?.sourceMatchUpId).toEqual(lone.matchUpId);

    // still pending, it is offered again (recorded) and may be relabelled
    const again = actionsOf(lone.matchUpId).find((action) => action.type === EXIT);
    expect(again.payload.recorded?.matchUpStatus).toEqual(matchUpStatus);
    const other = matchUpStatus === WALKOVER ? DEFAULTED : WALKOVER;
    result = call('setMatchUpStatus', {
      drawId,
      matchUpId,
      outcome: { ...again.payload.outcome, matchUpStatus: other },
    });
    expect(result.success).toEqual(true);
    pending = at(2, 3);
    expect(pending.matchUpStatus).toEqual(other);
    expect(pending.winningSide).toBeUndefined();

    // the opponent arrives, takes the walkover and advances
    const feeder = at(1, 3);
    result = call('setMatchUpStatus', { drawId, matchUpId: feeder.matchUpId, outcome: { winningSide: 1 } });
    expect(result.success).toEqual(true);
    const decided = at(2, 3);
    const arrived = feeder.sides.find((side: any) => side.sideNumber === 1).participantId;
    expect(decided.matchUpStatus).toEqual(other);
    expect(decided.winningSide).toEqual(3 - present.sideNumber);
    expect(decided.sides.find((side: any) => side.sideNumber === decided.winningSide).participantId).toEqual(arrived);
    const beyond = all().find((m: any) => m.matchUpId === decided.winnerMatchUpId);
    expect(beyond.sides.map((side: any) => side.participantId)).toContain(arrived);
  });

  it('the pending exit can be cleared through CLEAR_SCORE', () => {
    fedSeatDraw();
    const lone = at(2, 3);
    const exit = actionsOf(lone.matchUpId).find((action) => action.type === EXIT);
    let result = call('setMatchUpStatus', {
      outcome: { ...exit.payload.outcome, matchUpStatus: WALKOVER },
      matchUpId: lone.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);

    const clear = actionsOf(lone.matchUpId).find((action) => action.type === CLEAR_SCORE);
    expect(clear).toBeDefined();
    result = call('setMatchUpStatus', { ...clear.payload, outcome: clearOutcome });
    expect(result.success).toEqual(true);
    const cleared = at(2, 3);
    expect(cleared.matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(cleared.sideExitProvenance).toBeUndefined();
  });

  it('awarding the present participant is not offered, and is refused with nothing written', () => {
    fedSeatDraw();
    const lone = at(2, 3);
    const present = lone.sides.find((side: any) => side.participantId);
    const exit = actionsOf(lone.matchUpId).find((action) => action.type === EXIT);
    expect(exit.payload.outcome.winningSide).toEqual(3 - present.sideNumber);
    const result = call('setMatchUpStatus', {
      outcome: { matchUpStatus: WALKOVER, winningSide: present.sideNumber },
      matchUpId: lone.matchUpId,
      drawId,
    });
    expect(result.error).toBeDefined();
  });

  // every EXIT offered anywhere in a FEED_IN draw, across seeds: offered implies it succeeds
  it.each([1828, 1, 2, 3, 4, 5, 6, 7])('seed %s: every offered EXIT succeeds', (nonRandom) => {
    fedSeatDraw(nonRandom);
    const offered = all().flatMap((matchUp: any) =>
      actionsOf(matchUp.matchUpId).filter((action) => action.type === EXIT),
    );
    for (const exit of offered) {
      for (const matchUpStatus of exit.payload.matchUpStatuses) {
        fedSeatDraw(nonRandom);
        const { matchUpId, outcome } = exit.payload;
        const result = call('setMatchUpStatus', { drawId, matchUpId, outcome: { ...outcome, matchUpStatus } });
        expect(result.error).toBeUndefined();
      }
    }
  });
});

/**
 * Found by the same randomized testing, and the engine is right. With a pending EXIT recorded against the winner of
 * the matchUp that feeds it, that feeder still offers `SCORE`: re-scoring it with the same winner succeeds. Flipping
 * its winner is refused with `ERR_UNCHANGED_CANNOT_CHANGE_WINNING_SIDE`, as the exit-propagation concepts page states
 * ("Flipping the winner of the matchUp that feeds it is refused"), and `SCORE` documents that an outcome it covers may
 * still be refused for downstream dependencies. The refusal writes nothing and sends nothing.
 */
describe('the feeder of a pending EXIT', () => {
  it('LUCKY_DRAW: SCORE re-scores with the same winner; a flipped winner is refused with nothing written', () => {
    setSubscriptions({});
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawType: LUCKY_DRAW,
          participantsCount: 7,
          alternatesCount: 2,
          automated: true,
          drawSize: 8,
          drawId,
        },
      ],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      nonRandom: 1371,
      setState: true,
    });
    const feeder = at(1, 3);
    let result = call('setMatchUpStatus', { drawId, matchUpId: feeder.matchUpId, outcome: { winningSide: 2 } });
    expect(result.success).toEqual(true);

    const lone = all().find((m: any) => m.matchUpId === feeder.winnerMatchUpId);
    const exit = actionsOf(lone.matchUpId).find((action) => action.type === EXIT);
    result = call('setMatchUpStatus', {
      outcome: { ...exit.payload.outcome, matchUpStatus: WALKOVER },
      matchUpId: lone.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);

    const types = actionsOf(feeder.matchUpId).map((action) => action.type);
    expect(types).toContain(SCORE);
    expect(types).not.toContain(CLEAR_SCORE);

    result = call('setMatchUpStatus', { drawId, matchUpId: feeder.matchUpId, outcome: { winningSide: 1 } });
    expect(result.error?.code).toEqual(CANNOT_CHANGE_WINNING_SIDE.code);

    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-2', winningSide: 2 });
    result = call('setMatchUpStatus', { drawId, matchUpId: feeder.matchUpId, outcome });
    expect(result.success).toEqual(true);
    const pending = all().find((m: any) => m.matchUpId === lone.matchUpId);
    expect(pending.matchUpStatus).toEqual(WALKOVER);
    expect(pending.winningSide).toBeUndefined();
  });
});
