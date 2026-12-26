import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, vi } from 'vitest';

// constants
import { CANNOT_CHANGE_WINNING_SIDE, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A QUALIFYING RESULT IS HELD BY WHAT ITS LUCKY LOSER HAS PLAYED IN MAIN (found by randomized testing).
 *
 * A lucky loser stands in MAIN because they lost in qualifying: clearing that qualifying result takes them back out
 * of MAIN, as it takes out the qualifier who won it. Once the lucky loser had a result in MAIN, the clear was still
 * offered and accepted. Either they stayed in MAIN past a result they had played, having lost nothing to get there
 * (ADVANCED_ACROSS_LINK_FROM_UNDECIDED), or they were taken out and left a walkover or default in MAIN naming nobody
 * (WINNING_SIDE_WITHOUT_PARTICIPANT, EXIT_WITHOUT_LOSER).
 *
 * The lucky loser's MAIN result now holds the qualifying result, as the qualifier's does: the clear is not offered, and
 * the clear and a change of its winner are refused with nothing written and nothing announced. Before that MAIN result,
 * the clear still takes the lucky loser back out of MAIN.
 */

const drawId = 'd';
const record = () => Object.values(getTournamentRecords())[0] as any;
const drawDefinition = () => record().events[0].drawDefinitions[0];
const mainStructureId = () =>
  drawDefinition().structures.find((structure: any) => structure.stage === 'MAIN').structureId;
const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const find = (key: string) => drawMatchUps().find((matchUp: any) => coordinate(matchUp) === key);
const sideOf = (matchUp: any, participantId: string) =>
  matchUp.sides.find((side: any) => side.participantId === participantId)?.sideNumber;
const CLEAR = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };

function issues(): string[] {
  const structure: any = tournamentEngine.getStructureInconsistencies({ drawId });
  const draw: any = tournamentEngine.getDrawInconsistencies({ drawId });
  return [
    ...(structure.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...(draw.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...getInvariantViolations({ matchUps: drawMatchUps(), drawDefinition: drawDefinition() }).map(
      (issue) => issue.rule,
    ),
  ];
}

/** both qualifying matchUps decided, and the loser of `Qualifying|1|1` placed in MAIN as a lucky loser */
function placeTheLuckyLoser(): { luckyLoserId: string; mainKey: string } {
  setSubscriptions({ subscriptions: {} });
  const generated: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 4, qualifyingPositions: 2 }] }],
        drawType: SINGLE_ELIMINATION,
        participantsCount: 6,
        alternatesCount: 2,
        automated: true,
        drawSize: 8,
        drawId,
      },
    ],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: 6684,
    setState: true,
  });
  expect(generated.drawIds).toEqual([drawId]);
  for (const matchUp of drawMatchUps().filter((matchUp: any) => matchUp.stage === 'QUALIFYING')) {
    const scored: any = tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      outcome: { winningSide: 1 },
      drawId,
    });
    expect(scored.success).toEqual(true);
  }
  const luckyLoserId = find('Qualifying|1|1').sides.find((side: any) => side.sideNumber === 2).participantId;

  // the lucky loser takes a qualifier's seat whose opponent is a direct acceptance
  const seat = drawMatchUps()
    .filter((matchUp: any) => coordinate(matchUp).startsWith('Main|1|'))
    .flatMap((matchUp: any) => matchUp.sides.map((side: any) => ({ matchUp, side })))
    .find(
      ({ matchUp, side }: any) =>
        side.qualifier &&
        !side.participantId &&
        matchUp.sides.every((other: any) => other.participantId || other === side),
    );
  expect(seat).toBeDefined();
  const offered = tournamentEngine.positionActions({
    drawPosition: seat.side.drawPosition,
    structureId: mainStructureId(),
    drawId,
  }).validActions;
  const lucky = offered?.find((action: any) => action.type === 'LUCKY');
  expect(lucky?.availableLuckyLoserParticipantIds).toContain(luckyLoserId);

  const placed: any = tournamentEngine.luckyLoserDrawPositionAssignment({
    drawPosition: seat.side.drawPosition,
    luckyLoserParticipantId: luckyLoserId,
    structureId: mainStructureId(),
    drawId,
  });
  expect(placed.success).toEqual(true);
  const mainKey = coordinate(seat.matchUp);
  expect(find(mainKey).sides.map((side: any) => side.participantId)).toContain(luckyLoserId);
  expect(issues()).toEqual([]);
  return { luckyLoserId, mainKey };
}

/**
 * clearing `Qualifying|1|1` is not offered, and neither clearing it nor giving it to the lucky loser is accepted: each
 * writes nothing and announces nothing
 */
function expectClearRefused(mainKey: string) {
  const matchUpId = find('Qualifying|1|1').matchUpId;
  const offered = tournamentEngine
    .matchUpActions({ matchUpId, drawId })
    .validActions?.map((action: any) => action.type);
  expect(offered).not.toContain(CLEAR_SCORE);

  expectRefused({ matchUpId, outcome: CLEAR }, RESULTS_DOWNSTREAM.code, find(mainKey).matchUpId);
  expectRefused({ matchUpId, outcome: { winningSide: 2 } }, CANNOT_CHANGE_WINNING_SIDE.code);
}

function expectRefused(params: any, code: string, blockingMatchUpId?: string) {
  const before = canonicalJson(record());
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      (Object.values(topicConstants) as string[]).map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach(() => notices.push(topic)),
      ]),
    ),
  });
  const refused: any = tournamentEngine.setMatchUpStatus({ ...params, drawId });
  setSubscriptions({ subscriptions: {} });

  expect(refused.error?.code).toEqual(code);
  if (blockingMatchUpId) expect(refused.context?.blockingMatchUpId).toBe(blockingMatchUpId);
  expect(canonicalJson(record())).toEqual(before);
  expect(notices).toEqual([]);
  expect(issues()).toEqual([]);
}

it('the qualifying result is not cleared once the lucky loser has won in MAIN', () => {
  const { luckyLoserId, mainKey } = placeTheLuckyLoser();
  const played: any = tournamentEngine.setMatchUpStatus({
    outcome: { winningSide: sideOf(find(mainKey), luckyLoserId) },
    matchUpId: find(mainKey).matchUpId,
    drawId,
  });
  expect(played.success).toEqual(true);
  expect(issues()).toEqual([]);
  expectClearRefused(mainKey);
});

it('the qualifying result is not cleared once the lucky loser has lost in MAIN', () => {
  const { luckyLoserId, mainKey } = placeTheLuckyLoser();
  const played: any = tournamentEngine.setMatchUpStatus({
    outcome: { winningSide: 3 - sideOf(find(mainKey), luckyLoserId) },
    matchUpId: find(mainKey).matchUpId,
    drawId,
  });
  expect(played.success).toEqual(true);
  expect(issues()).toEqual([]);
  expectClearRefused(mainKey);
});

it('the qualifying result is not cleared once a walkover is recorded against the lucky loser in MAIN', () => {
  const { luckyLoserId, mainKey } = placeTheLuckyLoser();
  const matchUp = find(mainKey);
  const side = sideOf(matchUp, luckyLoserId);
  const exited: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 3 - side },
    matchUpId: matchUp.matchUpId,
    drawId,
  });
  expect(exited.success).toEqual(true);
  expect(issues()).toEqual([]);
  expectClearRefused(mainKey);
});

it('before the lucky loser plays in MAIN, clearing the qualifying result takes them back out', () => {
  const { luckyLoserId, mainKey } = placeTheLuckyLoser();
  const matchUpId = find('Qualifying|1|1').matchUpId;
  const offered = tournamentEngine
    .matchUpActions({ matchUpId, drawId })
    .validActions?.map((action: any) => action.type);
  expect(offered).toContain(CLEAR_SCORE);

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  try {
    const cleared = tournamentEngine.setMatchUpStatus({ matchUpId, outcome: CLEAR, drawId });
    expect(cleared.success).toEqual(true);
    expect(cleared).not.toHaveProperty('qualifierRemoved');
    expect(recorder).not.toHaveBeenCalled();
  } finally {
    recorder.mockRestore();
  }
  expect(find(mainKey).sides.map((side: any) => side.participantId)).not.toContain(luckyLoserId);
  expect(issues()).toEqual([]);
});
