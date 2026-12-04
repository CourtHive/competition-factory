import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { SINGLES_MATCHUP, TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { REMOVE_PARTICIPANT } from '@Constants/matchUpActionConstants';
import { EXISTING_OUTCOME } from '@Constants/errorConditionConstants';
import { topicConstants } from '@Constants/topicConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * A REMOVE_PARTICIPANT OFFERED FOR A TEAM LINE, SUBMITTED UNCHANGED, SUCCEEDS.
 *
 * Found by randomized testing, two ways the offer and `removeTieMatchUpParticipantId` disagreed:
 *
 *  - a team released from a dual it had advanced into past a BYE left its lineUp on the emptied side. Replacing the
 *    BYE with a team, after a swap had moved the BYE, took the advanced team back out of the final, and the final's
 *    lines went on naming its players with no team in the seat. A removal was offered for each of them and refused
 *    with PARTICIPANT_NOT_FOUND. The lineUp now leaves with the position, so there is nobody to offer.
 *  - a line given a winner without a score is decided: the writer refuses a removal there with EXISTING_OUTCOME, and
 *    the offer read only the score.
 */

const drawId = 'd';
const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const record = () => tournamentEngine.getTournament().tournamentRecord;

/** the randomized-testing fixture: a TEAM single elimination draw of 4 with generated lineUps */
function build(seed: number) {
  const result: any = mocksEngine.generateTournamentRecord({
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    drawProfiles: [
      {
        drawType: 'SINGLE_ELIMINATION',
        participantsCount: 4,
        alternatesCount: 2,
        eventType: TEAM,
        automated: true,
        drawSize: 4,
        drawId,
      },
    ],
    nonRandom: seed,
    setState: true,
  });
  expect(result.drawIds).toContain(drawId);
  const lineUps: any = generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true });
  expect(lineUps.error).toBeUndefined();
  const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
  return { structureId };
}

function captureTopics(): string[] {
  const topics: string[] = [];
  const subscriptions = Object.fromEntries(
    Object.values(topicConstants).map((topic: any) => [topic, () => topics.push(topic)]),
  );
  setSubscriptions({ subscriptions });
  return topics;
}

/** every REMOVE_PARTICIPANT offered on every line, each choice submitted unchanged from a fresh copy of the record */
function everyOfferedRemovalSucceeds(): number {
  const snapshot = structuredClone(record());
  let submitted = 0;
  for (const line of matchUps().filter((matchUp) => matchUp.collectionId)) {
    for (const sideNumber of [1, 2]) {
      const { validActions } = tournamentEngine.matchUpActions({ drawId, matchUpId: line.matchUpId, sideNumber });
      const removal = validActions?.find((action: any) => action.type === REMOVE_PARTICIPANT);
      for (const participantId of removal?.existingParticipantIds ?? []) {
        const result: any = tournamentEngine[removal.method]({ ...removal.payload, participantId });
        expect(result.error, `${line.matchUpId} side ${sideNumber}`).toBeUndefined();
        expect(result.success).toEqual(true);
        tournamentEngine.setState(structuredClone(snapshot));
        submitted += 1;
      }
    }
  }
  return submitted;
}

function invariantsClean() {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { inconsistencies } = tournamentEngine.getStructureInconsistencies({ drawId });
  expect(inconsistencies ?? []).toEqual([]);
  expect(getInvariantViolations({ matchUps: matchUps(), drawDefinition })).toEqual([]);
}

describe('a team released from a dual takes its lineUp', () => {
  it('a BYE, a swap and a team in the BYE seat leave the final with no lineUp and nothing refused (nonRandom 907)', () => {
    const { structureId } = build(907);
    const teamAt = (drawPosition: number) =>
      tournamentEngine
        .getEvent({ drawId })
        .drawDefinition.structures[0].positionAssignments.find((a: any) => a.drawPosition === drawPosition)
        .participantId;
    const displaced = teamAt(2);

    let result: any = tournamentEngine.removeDrawPositionAssignment({
      replaceWithBye: true,
      drawPosition: 2,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.swapDrawPositionAssignments({ drawPositions: [2, 1], structureId, drawId });
    expect(result.success).toEqual(true);

    // CONTROL: the team now at position 2 advanced past the BYE into the final, with its lineUp
    const finalBefore = matchUps().find((matchUp) => matchUp.matchUpType === TEAM_MATCHUP && matchUp.roundNumber === 2);
    const advanced = finalBefore.sides.find((side: any) => side.participantId);
    expect(advanced?.drawPosition).toEqual(2);
    expect(advanced?.lineUp?.length).toBeGreaterThan(0);

    result = tournamentEngine.assignDrawPosition({ participantId: displaced, drawPosition: 1, structureId, drawId });
    expect(result.success).toEqual(true);

    // the team went back to the first round, and its lineUp with it
    const final = matchUps().find((matchUp) => matchUp.matchUpType === TEAM_MATCHUP && matchUp.roundNumber === 2);
    expect(final.sides.filter((side: any) => side.participantId)).toEqual([]);
    expect(final.sides.filter((side: any) => side.lineUp)).toEqual([]);
    for (const line of final.tieMatchUps) expect(line.sides.filter((side: any) => side.participant)).toEqual([]);

    expect(everyOfferedRemovalSucceeds()).toBeGreaterThan(0);
    invariantsClean();
  });
});

describe('a line decided without a score keeps its participants', () => {
  function scoreWinnerOnly() {
    const line = matchUps().find(
      (matchUp) =>
        matchUp.matchUpType === SINGLES_MATCHUP &&
        matchUp.roundNumber === 1 &&
        matchUp.sides.every((s) => s.participant),
    );
    const result: any = tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: line.matchUpId,
      outcome: { winningSide: 2 },
    });
    expect(result.success).toEqual(true);
    // CONTROL: decided, and no score
    const scored = matchUps().find((matchUp) => matchUp.matchUpId === line.matchUpId);
    expect(scored.winningSide).toEqual(2);
    expect(scored.score?.scoreStringSide1 ?? '').toEqual('');
    return scored;
  }

  it('is not offered a removal, and the direct call is refused with nothing written (nonRandom 9198)', () => {
    build(9198);
    const line = scoreWinnerOnly();

    for (const sideNumber of [1, 2]) {
      const { validActions } = tournamentEngine.matchUpActions({ drawId, matchUpId: line.matchUpId, sideNumber });
      expect(validActions.find((action: any) => action.type === REMOVE_PARTICIPANT)).toBeUndefined();
    }
    expect(everyOfferedRemovalSucceeds()).toBeGreaterThan(0);

    const before = JSON.stringify(record());
    const topics = captureTopics();
    const participantId = line.sides[0].participantId;
    const result: any = tournamentEngine.removeTieMatchUpParticipantId({
      tieMatchUpId: line.matchUpId,
      participantId,
      drawId,
    });
    expect(result.error).toEqual(EXISTING_OUTCOME);
    expect(JSON.stringify(record())).toEqual(before);
    expect(topics).toEqual([]);
    setSubscriptions({ subscriptions: {} });
    invariantsClean();
  });
});
