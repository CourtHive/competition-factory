import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, vi } from 'vitest';

// constants
import { RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A QUALIFYING RESULT IS HELD BY WHAT ITS QUALIFIER HAS PLAYED IN MAIN (found by randomized testing).
 *
 * A qualifying structure feeds MAIN through a link whose target `feedProfile` is DRAW: its winner is placed at a
 * drawPosition, not into a matchUp the link names, so nothing downstream of the qualifying final was asked whether it
 * was active. Clearing the qualifying result after the qualifier had played in MAIN was offered and accepted, and left
 * them in MAIN, past a result they had played, having qualified from nothing (ADVANCED_ACROSS_LINK_FROM_UNDECIDED).
 *
 * The qualifier's MAIN result is now downstream of the qualifying result, as a winner's next result is within a
 * structure: the clear is not offered, and is refused with nothing written and nothing announced. Before that MAIN
 * result, the clear still takes the qualifier back out of MAIN.
 */

const drawId = 'd';
const record = () => Object.values(getTournamentRecords())[0] as any;
const drawDefinition = () => record().events[0].drawDefinitions[0];
const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const find = (key: string) => drawMatchUps().find((matchUp: any) => coordinate(matchUp) === key);
const CLEAR = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };

function issues(): string[] {
  const inconsistencies: any = tournamentEngine.getStructureInconsistencies({ drawId });
  return [
    ...(inconsistencies.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...getInvariantViolations({ matchUps: drawMatchUps(), drawDefinition: drawDefinition() }).map(
      (issue) => issue.rule,
    ),
  ];
}

/** the qualifying final's winner placed in MAIN at the BYE seat opposite drawPosition 1 */
function placeTheQualifier(): string {
  setSubscriptions({ subscriptions: {} });
  const generated: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 4, qualifyingPositions: 2 }] }],
        drawType: SINGLE_ELIMINATION,
        participantsCount: 5,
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
    expect(issues()).toEqual([]);
  }
  const qualifierId = find('Qualifying|1|1').sides.find((side: any) => side.sideNumber === 1).participantId;
  const mainStructureId = drawDefinition().structures.find((structure: any) => structure.stage === 'MAIN').structureId;
  const placed: any = tournamentEngine.qualifierDrawPositionAssignment({
    qualifyingParticipantId: qualifierId,
    structureId: mainStructureId,
    drawPosition: 2,
    drawId,
  });
  expect(placed.success).toEqual(true);
  expect(find('Main|1|1').sides.map((side: any) => side.participantId)).toContain(qualifierId);
  expect(issues()).toEqual([]);
  return qualifierId;
}

it('the qualifying result is not cleared once the qualifier has played in MAIN', () => {
  placeTheQualifier();
  const played: any = tournamentEngine.setMatchUpStatus({
    matchUpId: find('Main|1|1').matchUpId,
    outcome: { winningSide: 1 },
    drawId,
  });
  expect(played.success).toEqual(true);
  expect(issues()).toEqual([]);

  const matchUpId = find('Qualifying|1|1').matchUpId;
  const offered = tournamentEngine
    .matchUpActions({ matchUpId, drawId })
    .validActions?.map((action: any) => action.type);
  expect(offered).not.toContain(CLEAR_SCORE);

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
  const cleared: any = tournamentEngine.setMatchUpStatus({ matchUpId, outcome: CLEAR, drawId });
  setSubscriptions({ subscriptions: {} });

  expect(cleared).toMatchObject({
    error: RESULTS_DOWNSTREAM,
    context: { blockingMatchUpId: find('Main|1|1').matchUpId },
  });
  expect(canonicalJson(record())).toEqual(before);
  expect(notices).toEqual([]);
  expect(issues()).toEqual([]);
});

it('before the qualifier plays in MAIN, clearing the qualifying result takes them back out', () => {
  const qualifierId = placeTheQualifier();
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
  expect(find('Main|1|1').sides.map((side: any) => side.participantId)).not.toContain(qualifierId);
  expect(issues()).toEqual([]);
});
