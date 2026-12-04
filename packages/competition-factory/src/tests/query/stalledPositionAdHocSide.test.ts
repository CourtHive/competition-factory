import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { STALLED_POSITION } from '@Query/drawDefinition/getStructureInconsistencies';
import { playStalledChain } from '@Tests/testHarness/exitPropagation/stalledChain';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { AD_HOC, LADDER, SWISS } from '@Constants/drawDefinitionConstants';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { REMOVE_PARTICIPANT } from '@Constants/matchUpActionConstants';

/**
 * AN EMPTY SIDE OF AN AD HOC MATCHUP IS FILLED BY A DIRECTOR.
 *
 * Found by randomized testing: in an AD_HOC draw with one matchUp scored, removing a participant from the other
 * through the offered REMOVE_PARTICIPANT left `getDrawInconsistencies` reporting `STALLED_POSITION` ("opponent can
 * never arrive") and `valid: false`, while the same seat offered an assignment. An ad hoc matchUp (AD_HOC, SWISS,
 * LADDER) is fed by nothing: each side is filled by `assignMatchUpSideParticipant`, so an empty side is waiting on a
 * person, not on a result. It is reached the other way too: assigning one side of a matchUp whose sides are both empty.
 *
 * The evidence that these are false positives, rather than stuck draws, is the last step of each case: the seat is
 * filled through the action it offers and the matchUp is scored, with nothing reported.
 */

const DRAW_ID = 'adhoc';

const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ inContext: true, drawId: DRAW_ID }).matchUps ?? [];
const matchUpById = (matchUpId: string) => matchUps().find((matchUp) => matchUp.matchUpId === matchUpId);
const participantOn = (matchUpId: string, sideNumber: number): string =>
  matchUpById(matchUpId).sides.find((side: any) => side.sideNumber === sideNumber).participantId;

function check() {
  const drawDefinition = tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition;
  const result: any = getDrawInconsistencies({ drawDefinition, drawId: DRAW_ID });
  const stalled = (result.inconsistencies ?? []).filter((finding: any) => finding.issueType === STALLED_POSITION);
  return { valid: result.valid, stalled };
}

function offered(matchUpId: string, sideNumber: number): string[] {
  const result: any = tournamentEngine.matchUpActions({ drawId: DRAW_ID, matchUpId, sideNumber });
  return (result.validActions ?? []).map((action: any) => action.type);
}

function score(matchUpId: string) {
  const result = tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome: { winningSide: 1 } });
  expect(result.success).toEqual(true);
}

function remove(matchUpId: string, sideNumber: number) {
  expect(offered(matchUpId, sideNumber)).toContain(REMOVE_PARTICIPANT);
  const result = tournamentEngine.removeMatchUpSideParticipant({ drawId: DRAW_ID, matchUpId, sideNumber });
  expect(result.success).toEqual(true);
}

function assign(matchUpId: string, sideNumber: number, participantId: string) {
  expect(offered(matchUpId, sideNumber)).toContain(ASSIGN_PARTICIPANT);
  const result = tournamentEngine.assignMatchUpSideParticipant({
    drawId: DRAW_ID,
    matchUpId,
    sideNumber,
    participantId,
  });
  expect(result.success).toEqual(true);
}

/** the randomized-testing shape: drawSize 4, one round, so two matchUps */
function build(drawType: string) {
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize: 4, automated: true, roundsCount: 1, drawId: DRAW_ID }],
    setState: true,
  });
  expect(result.success).toEqual(true);
  const [first, second] = matchUps();
  expect(matchUps().length).toEqual(2);
  return { first: first.matchUpId, second: second.matchUpId };
}

describe.each([AD_HOC, SWISS])('%s: an empty side is filled by a director, not stalled', (drawType) => {
  it('after the offered REMOVE_PARTICIPANT beside a scored matchUp', () => {
    const { first, second } = build(drawType);
    score(first);
    const removed = participantOn(second, 2);
    remove(second, 2);

    expect(check()).toEqual({ valid: true, stalled: [] });
    expect(offered(second, 2)).toContain(ASSIGN_PARTICIPANT);

    assign(second, 2, removed);
    expect(check()).toEqual({ valid: true, stalled: [] });
    score(second);
    expect(check()).toEqual({ valid: true, stalled: [] });
  });

  it('after an assign to one side of a matchUp whose sides were both emptied', () => {
    const { first, second } = build(drawType);
    score(first);
    const sideOne = participantOn(second, 1);
    const sideTwo = participantOn(second, 2);
    remove(second, 1);
    remove(second, 2);
    expect(check()).toEqual({ valid: true, stalled: [] });

    assign(second, 1, sideOne);
    expect(check()).toEqual({ valid: true, stalled: [] });

    assign(second, 2, sideTwo);
    score(second);
    expect(check()).toEqual({ valid: true, stalled: [] });
  });
});

/**
 * A LADDER is ad hoc in shape: a challenge is a matchUp with participants on its sides and no draw positions. The
 * standing is hand-built here, as the ladder tests build it, with one challenge decided and one holding a single
 * participant, so nothing is playable and the draw has started: the shape the AD_HOC cases reach.
 */
it('LADDER: a challenge with an empty side is not stalled', () => {
  const challenge = (matchUpId: string, participantIds: (string | undefined)[], decided: boolean) => ({
    matchUpId,
    matchUpStatus: decided ? COMPLETED : TO_BE_PLAYED,
    ...(decided ? { winningSide: 1 } : {}),
    sides: participantIds.map((participantId, index) => ({ sideNumber: index + 1, participantId })),
  });
  const drawDefinition: any = {
    drawId: 'ladder',
    drawType: LADDER,
    structures: [
      {
        structureId: 'ladder-s',
        positionAssignments: [1, 2, 3, 4].map((drawPosition) => ({ drawPosition, participantId: `p${drawPosition}` })),
        matchUps: [challenge('c1', ['p2', 'p1'], true), challenge('c2', ['p4', undefined], false)],
      },
    ],
  };
  const result: any = getDrawInconsistencies({ drawDefinition, drawId: 'ladder' });
  const stalled = (result.inconsistencies ?? []).filter((finding: any) => finding.issueType === STALLED_POSITION);
  expect(stalled).toEqual([]);
  expect(result.valid).toEqual(true);
});

it('CONTROL: a stall in an elimination structure is still reported', () => {
  const drawId = 'adhoc-control-chain';
  playStalledChain(drawId);
  const drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
  const result: any = getDrawInconsistencies({ drawDefinition, drawId });
  const stalled = (result.inconsistencies ?? []).filter((finding: any) => finding.issueType === STALLED_POSITION);
  expect(stalled.length).toEqual(4);
  expect(result.valid).toEqual(false);
});
