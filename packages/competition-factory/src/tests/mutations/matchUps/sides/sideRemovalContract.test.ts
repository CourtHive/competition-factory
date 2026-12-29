import { enterManualWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CANNOT_REMOVE_PARTICIPANTS } from '@Constants/errorConditionConstants';
import { REMOVE_PARTICIPANT } from '@Constants/matchUpActionConstants';
import { AD_HOC } from '@Constants/drawDefinitionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * **REMOVE_PARTICIPANT is offered only where `removeMatchUpSideParticipant` accepts it.** Found by randomized testing.
 *
 * Two gaps, one writer:
 *  - a scored matchUp offered the removal of its winning side, and the call removed it, leaving a stored `winningSide`
 *    whose side held nobody (WINNING_SIDE_WITHOUT_PARTICIPANT). The menu read only a score value, so a result entered
 *    as a winner alone did not count, and the call checked nothing. The removal is now refused while a result stands,
 *    as `assignMatchUpSideParticipant` already refused it.
 *  - repeating a removal on a side already empty succeeded and wrote a modification. It is now refused.
 *
 * The contract: offered implies the call with its own payload succeeds; refused implies the record is byte-identical
 * and no notice was sent; the draw's inconsistencies stay empty after every step.
 */
const TOPICS = Object.values(topicConstants);
let notices: string[] = [];
function listen() {
  notices = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])),
  });
}

const record = () => JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));

function expectConsistent(drawId: string) {
  const drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
  const inconsistencies = getDrawInconsistencies({ drawDefinition }).inconsistencies ?? [];
  expect(inconsistencies.map((issue: any) => issue.issueType)).toEqual([]);
}

function removalOffer(drawId: string, matchUpId: string, sideNumber: number) {
  const { validActions } = tournamentEngine.matchUpActions({ drawId, matchUpId, sideNumber });
  return (validActions ?? []).find((action: any) => action.type === REMOVE_PARTICIPANT);
}

/** call the removal; a refusal must leave the record byte-identical and send nothing */
function remove(drawId: string, payload: any) {
  const before = record();
  listen();
  const result: any = tournamentEngine.removeMatchUpSideParticipant({ ...payload });
  if (result.error) {
    expect(record()).toEqual(before);
    expect(notices).toEqual([]);
  } else {
    expect(notices.length).toBeGreaterThan(0);
  }
  expectConsistent(drawId);
  return result;
}

function sideParticipant(drawId: string, matchUpId: string, sideNumber: number) {
  const { matchUp } = tournamentEngine.findMatchUp({ drawId, matchUpId });
  return matchUp.sides?.find((side: any) => side.sideNumber === sideNumber)?.participantId;
}

describe('REMOVE_PARTICIPANT on a scored matchUp', () => {
  function league() {
    setSubscriptions({});
    const result = mocksEngine.generateTournamentRecord({
      leagueProfiles: [{ teamsCount: 4, roundsCount: 'DOUBLE_ROUND_ROBIN', automated: true }],
      nonRandom: 7095,
      setState: true,
    });
    const drawId = result.drawIds[0];
    const dual = tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.find((m: any) => m.roundNumber === 2 && !m.collectionId);
    return { drawId, matchUpId: dual.matchUpId };
  }

  it('LEAGUE_DOUBLE_ROUND_ROBIN: offered before the result, and succeeds', () => {
    const { drawId, matchUpId } = league();
    const offer = removalOffer(drawId, matchUpId, 2);
    expect(offer).toBeDefined();
    const result = remove(drawId, offer.payload);
    expect(result.success).toEqual(true);
    expect(sideParticipant(drawId, matchUpId, 2)).toBeUndefined();
  });

  it.each([1, 2])('LEAGUE_DOUBLE_ROUND_ROBIN: a winner alone stands; side %s is not offered and is refused', (side) => {
    const { drawId, matchUpId } = league();
    const scored: any = enterManualWinner({ drawId, matchUpId, outcome: { winningSide: 2 } });
    expect(scored.success).toEqual(true);

    expect(removalOffer(drawId, matchUpId, side)).toBeUndefined();
    const { structureId } = tournamentEngine.findMatchUp({ drawId, matchUpId }).matchUp;
    const result = remove(drawId, { drawId, matchUpId, structureId, sideNumber: side });
    expect(result.error).toEqual(CANNOT_REMOVE_PARTICIPANTS);
    expect(sideParticipant(drawId, matchUpId, side)).toBeDefined();

    // with no side named both would go: refused the same way
    expect(remove(drawId, { drawId, matchUpId }).error).toEqual(CANNOT_REMOVE_PARTICIPANTS);
  });

  it('AD_HOC: a played score stands; the removal is not offered and is refused', () => {
    setSubscriptions({});
    const drawId = 'adhoc-scored';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: AD_HOC, drawId, drawSize: 8, roundsCount: 1, automated: true }],
      nonRandom: 18,
      setState: true,
    });
    const { matchUpId } = tournamentEngine.allDrawMatchUps({ drawId }).matchUps[0];
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-2', winningSide: 1 });
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toEqual(true);
    expect(removalOffer(drawId, matchUpId, 1)).toBeUndefined();
    expect(remove(drawId, { drawId, matchUpId, sideNumber: 1 }).error).toEqual(CANNOT_REMOVE_PARTICIPANTS);
  });
});

describe('REMOVE_PARTICIPANT on an empty side', () => {
  it('AD_HOC: the offered removal succeeds once; repeated, it is not offered and is refused', () => {
    setSubscriptions({});
    const drawId = 'd';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawType: AD_HOC,
          participantsCount: 5,
          alternatesCount: 2,
          automated: true,
          roundsCount: 3,
          drawSize: 8,
          drawId,
        },
      ],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      nonRandom: 18,
      setState: true,
    });
    const structure = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
    const matchUpId = structure.matchUps[1].matchUpId;

    const offer = removalOffer(drawId, matchUpId, 2);
    expect(offer).toBeDefined();
    expect(remove(drawId, offer.payload).success).toEqual(true);
    expect(sideParticipant(drawId, matchUpId, 2)).toBeUndefined();

    expect(removalOffer(drawId, matchUpId, 2)).toBeUndefined();
    const result = remove(drawId, offer.payload);
    expect(result.error).toEqual(CANNOT_REMOVE_PARTICIPANTS);
  });

  it('resetAdHocMatchUps with removeAssignments still resets a matchUp with nobody assigned', () => {
    setSubscriptions({});
    const drawId = 'adhoc-reset';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: AD_HOC, drawId, drawSize: 8, roundsCount: 1, automated: true }],
      setState: true,
    });
    const { matchUpId } = tournamentEngine.allDrawMatchUps({ drawId }).matchUps[0];
    expect(tournamentEngine.removeMatchUpSideParticipant({ drawId, matchUpId }).success).toEqual(true);
    const result: any = tournamentEngine.resetAdHocMatchUps({
      drawId,
      matchUpIds: [matchUpId],
      removeAssignments: true,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
  });
});
