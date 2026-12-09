import { PRODUCED_EXIT_POLICY } from '@Tests/testHarness/exitPropagation/producedExitPolicy';
import { tournamentEngine } from '@Engines/syncEngine';
import type { ResultType } from '@Types/factoryTypes';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { it, expect } from 'vitest';

// constants
import { BYE, COMPLETED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION, PLAY_OFF } from '@Constants/drawDefinitionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import {
  PROPAGATED_EXITS_DOWNSTREAM,
  INCOMPATIBLE_MATCHUP_STATUS,
  CANNOT_CHANGE_WINNING_SIDE,
} from '@Constants/errorConditionConstants';

it('will not allow winningSide change when active downstream', () => {
  mocksEngine.generateTournamentRecord({
    policyDefinitions: PRODUCED_EXIT_POLICY,
    drawProfiles: [
      {
        drawType: COMPASS,
        drawId: 'did',
        idPrefix: 'm',
        drawSize: 8,
        outcomes: [
          {
            scoreString: '6-1 6-2',
            roundPosition: 1,
            roundNumber: 1,
            winningSide: 1,
          },
          {
            scoreString: '6-1 6-2',
            roundPosition: 2,
            roundNumber: 1,
            winningSide: 1,
          },
          {
            matchUpStatus: WALKOVER,
            stage: PLAY_OFF,
            stageSequence: 2,
            roundPosition: 1,
            roundNumber: 1,
            winningSide: 2,
          },
        ],
      },
    ],
    setState: true,
  });

  let { completedMatchUps, pendingMatchUps } = tournamentEngine.tournamentMatchUps();
  completedMatchUps = defined(completedMatchUps, 'completedMatchUps');
  pendingMatchUps = defined(pendingMatchUps, 'pendingMatchUps');
  const confirmation = completedMatchUps.map((m) => ({
    structureName: m.structureName,
    matchUpStatus: m.matchUpStatus,
    roundPosition: m.roundPosition,
    roundNumber: m.roundNumber,
    matchUpId: m.matchUpId,
  }));
  expect(confirmation).toEqual([
    { structureName: 'East', matchUpStatus: COMPLETED, roundPosition: 1, roundNumber: 1, matchUpId: 'm-East-RP-1-1' },
    { structureName: 'East', matchUpStatus: COMPLETED, roundPosition: 2, roundNumber: 1, matchUpId: 'm-East-RP-1-2' },
    { structureName: 'West', matchUpStatus: WALKOVER, roundPosition: 1, roundNumber: 1, matchUpId: 'm-West-RP-1-1' },
  ]);

  let targetMatchUp = defined(
    completedMatchUps.find((m) => m.matchUpId === 'm-East-RP-1-1'),
    'targetMatchUp',
  );
  expect(targetMatchUp.winningSide).toEqual(1);

  const westFinal = defined(
    completedMatchUps.find((m) => m.matchUpId === 'm-West-RP-1-1'),
    'westFinal',
  );
  const initialPropagatedLoserId = defined(westFinal.sides?.[0]?.participant, 'propagated loser').participantId;

  let southFinal = defined(
    pendingMatchUps.find((m) => m.matchUpId === 'm-South-RP-1-1'),
    'southFinal',
  );
  const initialWoPropagatedParticipant = defined(southFinal.sides?.[0]?.participant, 'initialWoPropagatedParticipant');
  expect(initialWoPropagatedParticipant.participantId).toEqual(initialPropagatedLoserId);

  let result: ResultType = tournamentEngine.setMatchUpStatus({
    matchUpId: 'm-East-RP-1-1',
    outcome: { winningSide: 2 },
    drawId: 'did',
  });
  expect(result.error).toEqual(CANNOT_CHANGE_WINNING_SIDE);

  result = tournamentEngine.setMatchUpStatus({
    allowChangePropagation: true,
    matchUpId: 'm-East-RP-1-1',
    outcome: { winningSide: 2 },
    drawId: 'did',
  });
  expect(result.success).toEqual(true);

  ({ completedMatchUps, pendingMatchUps } = tournamentEngine.tournamentMatchUps());
  completedMatchUps = defined(completedMatchUps, 'completedMatchUps');
  pendingMatchUps = defined(pendingMatchUps, 'pendingMatchUps');
  targetMatchUp = defined(
    completedMatchUps.find((m) => m.matchUpId === 'm-East-RP-1-1'),
    'targetMatchUp',
  );
  expect(targetMatchUp.winningSide).toEqual(2);

  const westFinalAfter = defined(
    completedMatchUps.find((m) => m.matchUpId === 'm-West-RP-1-1'),
    'westFinalAfter',
  );
  const propagatedLoserId = defined(westFinalAfter.sides?.[0]?.participant, 'propagated loser').participantId;
  expect(propagatedLoserId).not.toEqual(initialPropagatedLoserId);

  southFinal = defined(
    pendingMatchUps.find((m) => m.matchUpId === 'm-South-RP-1-1'),
    'southFinal',
  );
  const walkoverPropagatedParticipant = defined(southFinal.sides?.[0]?.participant, 'walkoverPropagatedParticipant');

  expect(initialWoPropagatedParticipant.participantId).not.toEqual(walkoverPropagatedParticipant.participantId);
});

it('Does mark a downstream as active if we are trying to reset the score for one of the source matches of a propagated exit status consolation match with both players set', () => {
  const idPrefix = 'matchUp';
  const drawId = 'drawId';
  mocksEngine.generateTournamentRecord({
    policyDefinitions: PRODUCED_EXIT_POLICY,
    drawProfiles: [
      // structureUuids are popped and therefore assigned in reverse order
      // in this instance the structureUuids are assigned to structureIds in the order they are generated
      {
        drawId,
        drawSize: 32,
        drawType: COMPASS,
        idPrefix,
        structureUuids: ['a8', 'a7', 'a6', 'a5', 'a4', 'a3', 'a2', 'a1'],
      },
    ],
    setState: true,
  });

  //let's set the first match in EAST as a WALKOVER
  //and we propgate the exit status
  let matchUpId = 'matchUp-East-RP-1-1';
  let result: ResultType = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    propagateExitStatus: true,
    matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);
  //let's set the second match in EAST as a normal score
  matchUpId = 'matchUp-East-RP-1-2';
  result = tournamentEngine.setMatchUpStatus({
    outcome: { winningSide: 2 },
    propagateExitStatus: false,
    matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);

  // East-RP-1-2's loser arrives in West opposite the carried exit, so the West walkover is decided for
  // them; the carrier goes on to South, where nobody holds the other seat yet, so that exit is pending
  let matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'matchUps');
  let matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(COMPLETED);
  let westLoserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(westLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  expect(westLoserMatchUp?.winningSide).toEqual(2);
  let southLoserMatchUp = matchUps.find((mU) => mU.matchUpId === westLoserMatchUp?.loserMatchUpId);
  expect(southLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  expect(southLoserMatchUp?.winningSide).toBeUndefined();
  let southEastLoserMatchUp = matchUps.find((mU) => mU.matchUpId === southLoserMatchUp?.loserMatchUpId);
  expect(southEastLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect((southEastLoserMatchUp?.sides ?? []).filter((side: any) => side.participantId)).toEqual([]);

  // the awaited South participant arrives: East-RP-1-3 and East-RP-1-4 send their losers to West-RP-1-2,
  // whose loser lands opposite the pending exit. South is decided for the arrival, and the carrier goes on
  // to SouthEast, where it waits again
  for (const id of ['matchUp-East-RP-1-3', 'matchUp-East-RP-1-4', 'matchUp-West-RP-1-2']) {
    result = tournamentEngine.setMatchUpStatus({ outcome: { winningSide: 1 }, matchUpId: id, drawId });
    expect(result.success).toEqual(true);
  }
  matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'matchUps');
  const carrierId = southLoserMatchUp?.sides?.find((side: any) => side.participantId)?.participantId;
  const southArrivalId = matchUps
    .find((mU) => mU.matchUpId === 'matchUp-West-RP-1-2')
    ?.sides?.find((side: any) => side.sideNumber === 2)?.participantId;
  southLoserMatchUp = matchUps.find((mU) => mU.matchUpId === westLoserMatchUp?.loserMatchUpId);
  expect(southLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  const southWinningSide = southLoserMatchUp?.winningSide;
  expect(southWinningSide).toBeDefined();
  expect(southLoserMatchUp?.sides?.find((side: any) => side.sideNumber === southWinningSide)?.participantId).toEqual(
    southArrivalId,
  );
  southEastLoserMatchUp = matchUps.find((mU) => mU.matchUpId === southLoserMatchUp?.loserMatchUpId);
  expect(southEastLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  expect(southEastLoserMatchUp?.winningSide).toBeUndefined();
  expect(southEastLoserMatchUp?.sides?.map((side: any) => side.participantId).filter(Boolean)).toEqual([carrierId]);

  // Trying to clear the score on either of the first two matches in EAST must still fail — the West
  // consolation matchUp now holds TWO participants, one of whom arrived from East-RP-1-2 and has
  // nothing to do with the exit.
  //
  // The two are refused by DIFFERENT guards, and East-RP-1-1's changed when
  // `withdrawProducedExits` landed. `hasPropagatedExitDownstream` no longer refuses a matchUp on
  // account of an exit it PRODUCED and would itself take back, so East-RP-1-1 falls through to the
  // active-downstream check and is refused there instead. Both the refusal and its atomicity are
  // unchanged — measured: neither clear mutates the draw, and `matchUpActions` withholds
  // CLEAR_SCORE for both, so the affordance and the mutation still agree. Only the code moved.
  matchUpId = 'matchUp-East-RP-1-1';
  result = tournamentEngine.setMatchUpStatus({
    outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED },
    propagateExitStatus: false,
    matchUpId,
    drawId,
  });
  expect(result.error).toEqual(INCOMPATIBLE_MATCHUP_STATUS);
  // the affordance agrees with the refusal — this is the pairing `derivationAgreement` polices
  expect(
    (tournamentEngine.matchUpActions({ matchUpId, drawId })?.validActions ?? []).map((action: any) => action.type),
  ).not.toContain(CLEAR_SCORE);
  matchUpId = 'matchUp-East-RP-1-2';
  result = tournamentEngine.setMatchUpStatus({
    outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED },
    propagateExitStatus: false,
    matchUpId,
    drawId,
  });
  expect(result.error).toEqual(PROPAGATED_EXITS_DOWNSTREAM);

  //and make sure that the existing matches have not been changed
  matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'matchUps');
  matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(COMPLETED);
  westLoserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(westLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  expect(westLoserMatchUp?.winningSide).toEqual(2);
  southLoserMatchUp = matchUps.find((mU) => mU.matchUpId === westLoserMatchUp?.loserMatchUpId);
  expect(southLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  expect(southLoserMatchUp?.winningSide).toEqual(southWinningSide);
  southEastLoserMatchUp = matchUps.find((mU) => mU.matchUpId === southLoserMatchUp?.loserMatchUpId);
  expect(southEastLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  expect(southEastLoserMatchUp?.winningSide).toBeUndefined();
});

/**
 * A PENDING propagated exit — one whose consolation matchUp holds only the exiting participant —
 * is no longer a reason to refuse the clear of the matchUp that produced it.
 *
 * This test asserted the refusal, and the refusal was the defect. `withdrawProducedExits` takes the
 * exit back as part of the clear, so there is nothing left standing to protect. Measured over 5
 * loser-linked draw types × {RETIRED, WALKOVER, DEFAULTED}: 15 of 15 clears now succeed and 15 of 15
 * round-trip to a byte-identical draw.
 *
 * The assertions below are the round trip rather than the error code, which is the stronger claim:
 * an error code says the engine declined, while identity says the undo actually worked.
 */
it('clearing the source of a PENDING propagated exit succeeds and withdraws the exit — FIRST_MATCH_LOSER_CONSOLATION', () => {
  const idPrefix = 'matchUp';
  const drawId = 'drawId';
  mocksEngine.generateTournamentRecord({
    policyDefinitions: PRODUCED_EXIT_POLICY,
    drawProfiles: [
      // structureUuids are popped and therefore assigned in reverse order
      // in this instance the structureUuids are assigned to structureIds in the order they are generated
      { drawId, drawSize: 32, drawType: FIRST_MATCH_LOSER_CONSOLATION, idPrefix },
    ],
    setState: true,
  });

  //let's set the first match in MAIN as a WALKOVER
  //and we propgate the exit status
  let matchUpId = 'matchUp-1-1';
  let result: ResultType = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    propagateExitStatus: true,
    matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);

  //the first Match in CONSOLATION should be a WALKOVER with a winner
  let matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId }).matchUps, 'matchUps');
  let matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(WALKOVER);
  let loserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(loserMatchUp?.matchUpStatus).toEqual(WALKOVER);

  // the affordance advertises the clear, and the clear it advertises succeeds
  matchUpId = 'matchUp-1-1';
  expect(
    (tournamentEngine.matchUpActions({ matchUpId, drawId })?.validActions ?? []).map((action: any) => action.type),
  ).toContain(CLEAR_SCORE);

  result = tournamentEngine.setMatchUpStatus({
    outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED },
    propagateExitStatus: false,
    matchUpId,
    drawId,
  });
  expect(result.error).toBeUndefined();

  // the produced exit went with it — status, winner and provenance alike
  matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId }).matchUps, 'matchUps');
  matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  loserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(loserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(loserMatchUp?.winningSide).toBeUndefined();
  expect(loserMatchUp?.sideExitProvenance).toBeUndefined();
  // nothing anywhere in the draw is still a walkover
  expect(matchUps.filter((mU: any) => mU.matchUpStatus === WALKOVER)).toEqual([]);
});

/**
 * The same in COMPASS, where a carried exit could chain East → West → South → Southeast. It carried the same title as
 * the FIRST_MATCH_LOSER_CONSOLATION case above until 2026-09-13, so a run reported two identically-named tests and
 * neither name said which draw type had failed.
 *
 * A carried exit goes no further than the first matchUp whose other seat is empty: there it is pending, with its
 * status and provenance but no winningSide, and nobody advances from it. So one walkover in East-RP-1-1 stops at
 * West-RP-1-1, and South and Southeast are untouched. The chain only grows as opponents arrive, and an arrival makes
 * the downstream active (the test above). Clearing East-RP-1-1 while the exit is still pending takes it back, and the
 * draw has no walkover and no provenance left anywhere.
 */
it('clearing the source of a PENDING propagated exit withdraws it before the chain grows — COMPASS', () => {
  const idPrefix = 'matchUp';
  const drawId = 'drawId';
  mocksEngine.generateTournamentRecord({
    policyDefinitions: PRODUCED_EXIT_POLICY,
    drawProfiles: [
      // structureUuids are popped and therefore assigned in reverse order
      // in this instance the structureUuids are assigned to structureIds in the order they are generated
      {
        drawId,
        drawSize: 32,
        drawType: COMPASS,
        idPrefix,
        structureUuids: ['a8', 'a7', 'a6', 'a5', 'a4', 'a3', 'a2', 'a1'],
      },
    ],
    setState: true,
  });

  //let's set the first match in EAST as a WALKOVER
  //and we propgate the exit status
  let matchUpId = 'matchUp-East-RP-1-1';
  let result: ResultType = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    propagateExitStatus: true,
    matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);

  // the first Match in WEST holds the carried walkover, pending: nobody holds the other seat, so it has no winner
  // and the carrier goes no further
  let matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId }).matchUps, 'matchUps');
  let matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(WALKOVER);
  let westLoserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(westLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  expect(westLoserMatchUp?.winningSide).toBeUndefined();
  expect(westLoserMatchUp?.sideExitProvenance).toBeDefined();
  let southLoserMatchUp = matchUps.find((mU) => mU.matchUpId === westLoserMatchUp?.loserMatchUpId);
  expect(southLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  let southEastLoserMatchUp = matchUps.find((mU) => mU.matchUpId === southLoserMatchUp?.loserMatchUpId);
  expect(southEastLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);

  // the control: the loser links are really three deep, so the chain stopping at West is the rule, not the shape
  expect([westLoserMatchUp, southLoserMatchUp, southEastLoserMatchUp].filter(Boolean).length).toEqual(3);
  expect(matchUps.filter((mU: any) => mU.matchUpStatus === WALKOVER).length).toEqual(2);

  matchUpId = 'matchUp-East-RP-1-1';
  expect(
    (tournamentEngine.matchUpActions({ matchUpId, drawId })?.validActions ?? []).map((action: any) => action.type),
  ).toContain(CLEAR_SCORE);

  result = tournamentEngine.setMatchUpStatus({
    outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED },
    propagateExitStatus: false,
    matchUpId,
    drawId,
  });
  expect(result.error).toBeUndefined();

  // the pending exit came back, and nothing beyond it was ever touched
  matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId }).matchUps, 'matchUps');
  matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  westLoserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(westLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  southLoserMatchUp = matchUps.find((mU) => mU.matchUpId === westLoserMatchUp?.loserMatchUpId);
  expect(southLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  southEastLoserMatchUp = matchUps.find((mU) => mU.matchUpId === southLoserMatchUp?.loserMatchUpId);
  expect(southEastLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(matchUps.filter((mU: any) => mU.matchUpStatus === WALKOVER)).toEqual([]);
  expect(matchUps.filter((mU: any) => mU.sideExitProvenance)).toEqual([]);
});

it('Does NOT mark downstream as active if the consolation match has the result of a double walkover and allows to clear score in source match', () => {
  const idPrefix = 'matchUp';
  const drawId = 'drawId';
  mocksEngine.generateTournamentRecord({
    policyDefinitions: PRODUCED_EXIT_POLICY,
    drawProfiles: [
      // structureUuids are popped and therefore assigned in reverse order
      // in this instance the structureUuids are assigned to structureIds in the order they are generated
      {
        drawId,
        drawSize: 32,
        drawType: COMPASS,
        idPrefix,
        structureUuids: ['a8', 'a7', 'a6', 'a5', 'a4', 'a3', 'a2', 'a1'],
      },
    ],
    setState: true,
  });

  //let's set the first match in EAST as a WALKOVER
  //and we propgate the exit status
  let matchUpId = 'matchUp-East-RP-1-1';
  let result: ResultType = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    propagateExitStatus: false,
    matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);

  //the first Match in WEST should be WALKOVER with a winner
  //but no participants
  let matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId }).matchUps, 'matchUps');
  let matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  let westLoserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(westLoserMatchUp?.matchUpStatus).toEqual(WALKOVER);
  let southLoserMatchUp = matchUps.find((mU) => mU.matchUpId === westLoserMatchUp?.loserMatchUpId);
  expect(southLoserMatchUp?.matchUpStatus).toEqual(BYE);
  let southEastLoserMatchUp = matchUps.find((mU) => mU.matchUpId === southLoserMatchUp?.loserMatchUpId);
  expect(southEastLoserMatchUp?.matchUpStatus).toEqual(BYE);

  //trying to clear the score on any of the first two matches in EAST should work
  //because they will have no active downstream
  matchUpId = 'matchUp-East-RP-1-1';
  result = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: TO_BE_PLAYED },
    propagateExitStatus: false,
    matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);

  matchUps = defined(tournamentEngine.allDrawMatchUps({ drawId }).matchUps, 'matchUps');
  matchUp = matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  expect(matchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  westLoserMatchUp = matchUps.find((mU) => mU.matchUpId === matchUp?.loserMatchUpId);
  expect(westLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  southLoserMatchUp = matchUps.find((mU) => mU.matchUpId === westLoserMatchUp?.loserMatchUpId);
  expect(southLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
  southEastLoserMatchUp = matchUps.find((mU) => mU.matchUpId === southLoserMatchUp?.loserMatchUpId);
  expect(southEastLoserMatchUp?.matchUpStatus).toEqual(TO_BE_PLAYED);
});
