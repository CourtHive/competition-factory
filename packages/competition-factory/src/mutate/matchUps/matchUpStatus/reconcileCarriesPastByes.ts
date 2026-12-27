import type { ExitWriter } from '@Mutate/matchUps/drawPositions/progressExitStatus';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { carryExitOnward } from '@Mutate/matchUps/matchUpStatus/carryExitOnward';
import { carryCandidates, findOwedCarry } from './owedCarry';
export { findOwedCarry } from './owedCarry';
import { currentSideReceipts } from '@Query/matchUps/exitReceiptSides';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { isExit } from '@Validators/isExit';
import { settleUnlessIdle } from './indexPrecheck';

// constants and types
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * AN EXIT CARRIED PAST A LATE BYE IS WRITTEN WHERE THE CARRIER LANDS: a propagated exit encountering a BYE is
 * advanced, and in both cases the BYE remains a BYE.
 *
 * When the BYE is in the seat first, a carrier arriving opposite it is carried past by `progressExitStatus` RULE 1 and
 * the exit is written where it lands (RULE 2, 3 or 4). When the carrier is seated first and the BYE arrives LATER, the
 * BYE cascade moved the carrier on and wrote nothing: the matchUp it landed in held it as an ordinary participant, and
 * whoever arrived there was given a match against somebody who had withdrawn. The order two results were entered in
 * decided whether an exit counted (MODIFIED_FEED_IN_CHAMPIONSHIP 8/8, census 20037222's draw).
 *
 * Asked of the draw as it stands once the mutation has settled, not inside the BYE cascade: a BYE placed mid-direction
 * (`propagateUnfillableLoserBye`) can sit in front of an exit the direction's own `progressExitStatus` loop is about to
 * carry, and carrying it there too wrote it twice (census w1 9000373, OLYMPIC 32/29, refused after mutating the draw).
 * Settled, an exit the loop carried has decided the matchUp it reached, and is left alone.
 *
 * A BYE matchUp qualifies when exactly one side records a carried exit, that side holds a participant, and the matchUp
 * the participant now stands in a round on, in the same structure, has no result. The carry is the forward path's own
 * loop (`carryExitOnward` → `progressExitStatus`), replayed from the BYE matchUp, so where the exit lands and what it
 * decides is RULE 1–4's answer, not a second one.
 */
export function reconcileCarriesPastByes({
  tournamentRecord,
  drawDefinition,
  writeExit,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  writeExit?: ExitWriter;
  event?: Event;
}): ResultType | undefined {
  if (!drawDefinition) return undefined;
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  // the cheap read first: a BYE matchUp recording a carried exit, before the index is built
  if (!carryCandidates(matchUpsMap, new Set()).length) return undefined;
  // no carry owed on the structural index: the pass's hydration would find the same, and write nothing
  return settleUnlessIdle({
    detect: (inContextDrawMatchUps) => findOwedCarry({ inContextDrawMatchUps, drawDefinition, matchUpsMap }),
    run: () => carryPastByes({ tournamentRecord, drawDefinition, writeExit, event }),
    site: 'reconcileCarriesPastByes',
    idle: undefined,
    drawDefinition,
  });
}

function carryPastByes({
  tournamentRecord,
  drawDefinition,
  writeExit,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  writeExit?: ExitWriter;
  event?: Event;
}): ResultType | undefined {
  const carriedOn = new Set<string>();
  // each carry settles one BYE matchUp; bounded as a draw is
  for (let pass = 0; pass < 16; pass += 1) {
    const matchUpsMap = getMatchUpsMap({ drawDefinition });
    // the cheap read first: a BYE matchUp recording a carried exit, before anything is hydrated
    if (!carryCandidates(matchUpsMap, carriedOn).length) return undefined;
    const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [];
    const carry = findOwedCarry({ inContextDrawMatchUps, drawDefinition, matchUpsMap, carriedOn });
    if (!carry) return undefined;
    carriedOn.add(carry.byeMatchUp.matchUpId);

    const origin = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === carry.sourceMatchUpId);
    const result = carryExitOnward({
      context: {
        // the origin's reason is read from its own `sideStatusCodes` by `progressExitStatus`
        sourceMatchUpStatus: carry.matchUpStatus,
        sourceWinningSide: origin?.winningSide,
        sourceMatchUpId: carry.sourceMatchUpId,
        loserParticipantId: carry.carrierId,
        loserMatchUp: carry.byeMatchUp,
        matchUpsMap,
      },
      propagateExitStatus: true,
      writeExit,
      tournamentRecord,
      drawDefinition,
      event,
    });
    if (result?.error) return result;
  }
  return undefined;
}

/** The winner link can seat the carrier only after the ordinary late-BYE pass has run.
 * Walk their BYEs back to the last receipt, then use the same forward path as an exit entered last. */
export function carryAcrossByeLink({
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  matchUpsMap,
  participantId,
  target,
  feeder,
  event,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  participantId?: string;
  target: HydratedMatchUp;
  feeder: HydratedMatchUp;
  event?: Event;
}): ResultType | undefined {
  if (!participantId || target.matchUpStatus !== TO_BE_PLAYED || target.winningSide) return undefined;
  const seen = new Set<string>();
  let step: HydratedMatchUp | undefined = feeder;
  while (step?.matchUpStatus === BYE && !seen.has(step.matchUpId)) {
    const id: string = step.matchUpId;
    seen.add(id);
    const side = step.sides?.find((s) => s.participantId === participantId)?.sideNumber;
    if (!side || !step.sides?.some((s) => s.bye)) return undefined;
    const stored = matchUpsMap.drawMatchUps.find((m) => m.matchUpId === id);
    const entry = currentSideReceipts(stored, step, drawDefinition)?.[side];
    const status = carriedExitStatus(entry);
    if (status && entry?.sourceMatchUpId) {
      const source = inContextDrawMatchUps.find((m) => m.matchUpId === entry.sourceMatchUpId);
      // The winner and loser of the same exit have met again.
      const winner = source?.sides?.find((s) => s.sideNumber === source.winningSide)?.participantId;
      if (
        !winner ||
        !source?.winningSide ||
        !isExit(source.matchUpStatus) ||
        !source.sides?.some((s) => s.participantId === participantId && s.sideNumber !== source.winningSide) ||
        !target.sides?.some((s) => s.participantId === winner)
      )
        return undefined;
      const result = carryExitOnward({
        context: {
          sourceMatchUpStatus: status,
          sourceWinningSide: source.winningSide,
          sourceMatchUpId: source.matchUpId,
          loserParticipantId: participantId,
          loserMatchUp: stored,
          matchUpsMap,
        },
        propagateExitStatus: true,
        tournamentRecord,
        drawDefinition,
        event,
      });
      return result ?? SUCCESS;
    }
    step = inContextDrawMatchUps.find(
      (m) =>
        m.structureId === feeder.structureId &&
        m.winnerMatchUpId === id &&
        m.sides?.some((s) => s.participantId === participantId),
    );
  }
  return undefined;
}
