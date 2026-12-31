import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A single exit may not be awarded to a PHANTOM slot — a vacant drawPosition with no incoming player.
 *
 * `checkParticipants` waives the two-participant requirement for a one-sided exit, and it has to:
 * `progressExitStatus` RULE 2 awards a carried exit to the side WITHOUT the exit, and that side is
 * empty until the opponent arrives. A rule requiring the winner to hold a participant would forbid
 * the engine's own output.
 *
 * A numbered position with no participant may already be reserved for a loser. Follow the
 * incoming link to tell whether a player is still due. The propagation flag alone grants no
 * right to award the match to a vacant position.
 *
 * | shape | meaning | awardable |
 * |---|---|---|
 * | holds a participant, opponent still to arrive | a walkover over nobody yet (2026-09-17) | **no** |
 * | holds a participant, opponent a BYE | a BYE matchUp never has a winningSide (2026-09-17) | **no** |
 * | a qualifier | a seat reserved for a named participant | yes |
 * | no `drawPosition` at all | an unfilled feed slot, awaiting its arrival | yes |
 * | vacant position awaiting the loser of an undecided match | a reserved seat | yes |
 * | vacant position with no feeder | a seat claimed by nobody | **no** |
 *
 * The unfilled-feed-slot row is not hypothetical: it is the state the sequences in
 * `propagatedByeYieldsToArrivingLoser.test.ts` construct, where a director re-scores a double exit
 * down to a single walkover before the opposing feed has arrived. An earlier and blunter version of
 * this rule — "the winner must hold a participant" — broke all of them, which is how the distinction
 * was found rather than assumed.
 *
 * A BYE matchUp takes no single exit in either direction (decided 2026-09-13 for the BYE as winner,
 * 2026-09-17 for the player as winner): the BYE always advances its opponent. See the last two cases.
 */

const DRAW_ID = 'exit-phantom-slot';

/** Score one MAIN matchUp so that exactly one participant is fed into the consolation. */
function halfFilledConsolationMatchUp() {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ participantsCount: 16, drawSize: 16, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawId: DRAW_ID }],
    nonRandom: 1,
    setState: true,
  });

  const main = tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
    .matchUps.find(
      (matchUp: any) => matchUp.stage === 'MAIN' && matchUp.roundNumber === 1 && matchUp.roundPosition === 1,
    );
  const scored: any = tournamentEngine.setMatchUpStatus({
    matchUpId: main.matchUpId,
    outcome: { winningSide: 1 },
    drawId: DRAW_ID,
  });
  expect(scored.error).toBeUndefined();

  const consolation = tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
    .matchUps.find(
      (matchUp: any) =>
        matchUp.stage !== 'MAIN' && (matchUp.sides ?? []).filter((side: any) => side.participantId).length === 1,
    );
  // the control: the whole file is about a matchUp with exactly one occupant
  expect(consolation?.matchUpId, 'no half-filled consolation matchUp was produced').toBeDefined();

  const occupied = consolation.sides.find((side: any) => side.participantId);
  const emptySide = consolation.sides.find((side: any) => !side.participantId);
  // and the empty side must be a CLAIMED seat, not an unfilled feed slot — otherwise this is the
  // legitimate shape and the refusal below would be wrong
  expect(emptySide?.drawPosition, 'the empty side holds no drawPosition — not the phantom shape').toBeDefined();

  return { consolation, occupiedSideNumber: occupied.sideNumber, emptySideNumber: emptySide.sideNumber };
}

it.each([WALKOVER, DEFAULTED])('a %s waits for the loser due to fill a vacant position', (matchUpStatus) => {
  const { consolation, emptySideNumber } = halfFilledConsolationMatchUp();
  const result = tournamentEngine.setMatchUpStatus({
    matchUpId: consolation.matchUpId,
    outcome: { matchUpStatus, winningSide: emptySideNumber },
    propagateExitStatus: true,
    drawId: DRAW_ID,
  });
  expect(result.success).toBe(true);
  const after = tournamentEngine.findMatchUp({ matchUpId: consolation.matchUpId, drawId: DRAW_ID }).matchUp;
  expect(after?.matchUpStatus).toBe(matchUpStatus);
  expect(after?.winningSide).toBeUndefined();
});

it.each([WALKOVER, DEFAULTED])('a %s cannot be awarded to a vacant position without a feeder', (matchUpStatus) => {
  const { consolation, emptySideNumber } = halfFilledConsolationMatchUp();
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const draw = record?.events?.[0].drawDefinitions?.[0];
  if (!draw) throw new Error('Missing draw');
  draw.links = [];
  expect(tournamentEngine.setState(record).success).toBe(true);

  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: consolation.matchUpId,
    outcome: { matchUpStatus, winningSide: emptySideNumber },
    propagateExitStatus: true,
    drawId: DRAW_ID,
  });
  expect(result.error).toEqual(INVALID_MATCHUP_STATUS);

  // ERROR_IMPLIES_NO_MUTATION: the refusal leaves the matchUp exactly as it was
  const after = tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
    .matchUps.find((matchUp: any) => matchUp.matchUpId === consolation.matchUpId);
  expect(after.matchUpStatus).toEqual(consolation.matchUpStatus);
  expect(after.winningSide).toBeUndefined();
});

/**
 * Nor to the participant who is already there, while their opponent is still to ARRIVE.
 *
 * This case read "IS still awarded" until 2026-09-17: it pinned what the waiver happened to accept, not
 * a decision. The pending-exit arrival path makes whoever arrives the WINNER — that is the designed
 * pending exit, where the present participant withdrew and the empty side wins — so a walkover
 * awarded to the present participant produced two winners of one matchUp once the opponent arrived:
 * both advanced and the entered winner never reached the loser structure (a two-step
 * DROPPED_PROGRESSION on DOUBLE_ELIMINATION). So it is refused. Against a BYE it is refused too — see the
 * last case in this file.
 */
it.each([WALKOVER, DEFAULTED])(
  'a %s is NOT awarded to the participant who is there before their opponent',
  (matchUpStatus) => {
    const { consolation, occupiedSideNumber } = halfFilledConsolationMatchUp();

    const result: any = tournamentEngine.setMatchUpStatus({
      matchUpId: consolation.matchUpId,
      outcome: { matchUpStatus, winningSide: occupiedSideNumber },
      propagateExitStatus: true,
      drawId: DRAW_ID,
    });
    expect(result.error).toEqual(INVALID_MATCHUP_STATUS);

    const after = tournamentEngine
      .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
      .matchUps.find((matchUp: any) => matchUp.matchUpId === consolation.matchUpId);
    expect(after.matchUpStatus).toEqual(consolation.matchUpStatus);
    expect(after.winningSide).toBeUndefined();
  },
);

/**
 * The shape that was actually reached: the opponent's slot holds no drawPosition yet, because the
 * matchUp feeding it is undecided. Census 9100555 shrunk to two steps: the walkover was accepted, then
 * `Main r1p2`'s winner arrived, was made the winner of the walkover too, and both advanced.
 */
it('DOUBLE_ELIMINATION — a walkover for the present player before the opponent is decided is refused', () => {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ participantsCount: 6, drawSize: 8, drawType: DOUBLE_ELIMINATION, drawId: DRAW_ID }],
    nonRandom: 9100555,
    setState: true,
  });
  const find = (roundNumber: number, roundPosition: number) =>
    tournamentEngine
      .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
      .matchUps.find(
        (m: any) => m.structureName === 'Main' && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
      );

  const halfFilled = find(2, 1);
  const present = halfFilled.sides.find((side: any) => side.participantId);
  expect(halfFilled.sides.filter((side: any) => side.participantId).length).toEqual(1);

  let result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: present.sideNumber },
    matchUpId: halfFilled.matchUpId,
    propagateExitStatus: true,
    drawId: DRAW_ID,
  });
  expect(result.error).toEqual(INVALID_MATCHUP_STATUS);

  result = tournamentEngine.setMatchUpStatus({
    matchUpId: find(1, 2).matchUpId,
    outcome: { winningSide: 1 },
    propagateExitStatus: true,
    drawId: DRAW_ID,
  });
  expect(result.error).toBeUndefined();
  expect(tournamentEngine.getDrawInconsistencies({ drawId: DRAW_ID }).inconsistencies ?? []).toEqual([]);
});

/**
 * The other direction of the gate: with `propagateExitStatus` OFF, the same call was ALREADY
 * refused. This pins that the fix did not silently change the flag's meaning — it removed a
 * divergence between the two, rather than creating a new one.
 */
it.each([WALKOVER, DEFAULTED])('a %s on a half-filled matchUp is refused without propagateExitStatus', (status) => {
  const { consolation, occupiedSideNumber } = halfFilledConsolationMatchUp();

  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: consolation.matchUpId,
    outcome: { matchUpStatus: status, winningSide: occupiedSideNumber },
    propagateExitStatus: false,
    drawId: DRAW_ID,
  });
  expect(result.error).toEqual(INVALID_MATCHUP_STATUS);
});

/**
 * A BYE CAN NEVER BE THE WINNING SIDE, and this test exists because #4858 allowed it.
 *
 * #4858's rationale was that whether a player can lose a walkover to an opponent who does not exist
 * is a rules question for a governing body, of the kind `propagateRetirementAsExit` exists to stop
 * the engine answering on its own. **That was wrong. The engine had already answered it**, in two
 * places, and the alternative it names is not a policy — it is a bug class:
 *
 *  - `getExitWinningSide`: *"A BYE draw position can never be the winning side. […] this guard
 *    exists so a future caller that forgets to filter cannot resurrect the 'advance the empty/BYE
 *    side' bug class."*
 *  - `progressExitStatus` RULE 1: when the opponent is a BYE the participant **advances through
 *    it** — *"the BYE cascade has already moved them forward […] NOT a WALKOVER"* — and the exit is
 *    re-propagated onto wherever they landed.
 *
 * Stated independently, before either was shown: *"A player that encounters a BYE gets
 * advanced; a player being advanced by a WALKOVER hits a BYE and continues advancing […] if they are
 * propagating their WALKOVER status all the way through then their WALKOVER occurs AFTER their
 * fall-through position is advanced by the BYE."*
 *
 * So the propagation path never produces this state; only a direct entry could. The second case
 * below is the one that matters most — it pins that the DEFENSIBLE half still works, so this is a
 * refusal of an impossible outcome rather than a ban on scoring a matchUp that contains a bye.
 */
const byeMatchUp = () => {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    // 6 of 8 leaves two byes: MAIN r1p1 is `[participant, BYE]` and r1p4 is `[BYE, participant]`
    drawProfiles: [{ participantsCount: 6, drawSize: 8, drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawId: DRAW_ID }],
    nonRandom: 1,
    setState: true,
  });

  const matchUp = tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
    .matchUps.find(
      (candidate: any) => candidate.stage === 'MAIN' && candidate.roundNumber === 1 && candidate.roundPosition === 1,
    );

  const byeSide = matchUp.sides.find((side: any) => side.bye);
  const playerSide = matchUp.sides.find((side: any) => side.participantId);
  // the control: this really is a bye matchUp with exactly one real participant
  expect(byeSide?.sideNumber, 'MAIN r1p1 is not a BYE matchUp in this reduction').toBeDefined();
  expect(playerSide?.participantId).toBeDefined();

  return { matchUp, byeSideNumber: byeSide.sideNumber, playerSideNumber: playerSide.sideNumber };
};

it.each([WALKOVER, DEFAULTED])('a %s cannot be awarded to a BYE side', (matchUpStatus) => {
  const { matchUp, byeSideNumber } = byeMatchUp();

  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: matchUp.matchUpId,
    outcome: { matchUpStatus, winningSide: byeSideNumber },
    propagateExitStatus: true,
    drawId: DRAW_ID,
  });
  expect(result.error).toEqual(INVALID_MATCHUP_STATUS);

  // and the refusal is atomic — the matchUp is still the BYE it was
  const after = tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
    .matchUps.find((candidate: any) => candidate.matchUpId === matchUp.matchUpId);
  expect(after.matchUpStatus).toEqual(matchUp.matchUpStatus);
  expect(after.winningSide).toBeUndefined();
});

/**
 * Nor to the present player: a matchUp containing a BYE cannot have a winningSide, in either
 * direction. The BYE always advances its opponent.
 *
 * This case read "IS still accepted on a bye matchUp for the present player" until then, on the
 * reasoning that refusing the bye as a WINNER must not become a refusal to record anything on a
 * matchUp that merely contains one. There is nothing to record there: a walkover entered before a BYE
 * ARRIVES is advanced through it with the player (`progressExitStatus` RULE 1) and occurs where they
 * land, never on the BYE matchUp.
 */
it.each([WALKOVER, DEFAULTED])(
  'a %s is NOT accepted on a bye matchUp for the present player either',
  (matchUpStatus) => {
    const { matchUp, playerSideNumber } = byeMatchUp();

    const result: any = tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      outcome: { matchUpStatus, winningSide: playerSideNumber },
      propagateExitStatus: true,
      drawId: DRAW_ID,
    });
    expect(result.error).toEqual(INVALID_MATCHUP_STATUS);

    const after = tournamentEngine
      .allDrawMatchUps({ inContext: true, drawId: DRAW_ID })
      .matchUps.find((candidate: any) => candidate.matchUpId === matchUp.matchUpId);
    expect(after.matchUpStatus).toEqual(matchUp.matchUpStatus);
    expect(after.winningSide).toBeUndefined();
  },
);
