import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { SideExitProvenance } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'exit-entered-again';

/** how many exits a match records as having arrived from another match */
function carriedExits(matchUp: { sideExitProvenance?: SideExitProvenance }) {
  return Object.values(matchUp.sideExitProvenance ?? {}).filter((receipt) => receipt.matchUpStatus).length;
}

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

const matches = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    matches().find((m) => m.stage === MAIN && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );
/** every match outside the first structure that records an exit arriving from this result */
const carried = (sourceMatchUpId: string) =>
  matches().filter((matchUp) => matchUp.stage !== MAIN && exitCarriedFrom({ sourceMatchUpId, matchUp }));

function attempt(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const flag = propagateExitStatus === undefined ? {} : { propagateExitStatus };
  return engine.setMatchUpStatus({ drawId, matchUpId, outcome, ...flag });
}
function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const result = attempt(matchUpId, outcome, propagateExitStatus);
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

function generate(drawType: string) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
}

const loserOf = (roundPosition: number) => {
  const match = main(1, roundPosition);
  return defined(match.sides?.find((side) => side.sideNumber !== match.winningSide)?.participantId);
};
const matchOf = (participantIds: string[]) =>
  defined(
    matches().find(
      (m) => m.stage !== MAIN && participantIds.every((id) => m.sides?.some((side) => side.participantId === id)),
    ),
    'the match of these players',
  );

/** what every match holds, read by place */
const standing = () =>
  matches()
    .map((m) => ({
      at: [m.structureName, m.roundNumber, m.roundPosition].join(' '),
      players: m.sides?.map((side) => side.participantId),
      status: m.matchUpStatus,
      winner: m.winningSide,
      exits: carriedExits(m),
      positions: m.drawPositions,
      score: m.score,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS])('%s', (drawType) => {
  describe.each([WALKOVER, DEFAULTED] as const)('a carried %s entered again', (matchUpStatus) => {
    const exit: MatchUpOutcome = { matchUpStatus, winningSide: 1 };

    /** The first match's loser carries its exit to the neighbouring loser, who wins their match by it. */
    function carry(neighbourFirst: boolean) {
      generate(drawType);
      const [first, second] = [main(1, 1).matchUpId, main(1, 2).matchUpId];
      if (neighbourFirst) enter(second, { winningSide: 1 });
      enter(first, exit, true);
      if (!neighbourFirst) enter(second, { winningSide: 1 });
      expect(carried(first).length).toBeGreaterThan(0);
      const awarded = matchOf([loserOf(1), loserOf(2)]);
      expect(awarded.matchUpStatus).toBe(matchUpStatus);
      expect(awarded.sides?.find((side) => side.sideNumber === awarded.winningSide)?.participantId).toBe(loserOf(2));
      return first;
    }

    it.each([true, false])(
      'carries a withheld exit when explicitly requested, neighbour first %s',
      (neighbourFirst) => {
        carry(neighbourFirst);
        const expected = standing();
        generate(drawType);
        const [first, second] = [main(1, 1).matchUpId, main(1, 2).matchUpId];
        if (neighbourFirst) enter(second, { winningSide: 1 });
        enter(first, exit, false);
        expect(carried(first)).toStrictEqual([]);
        const changed: { matchUp: { matchUpId: string } }[] = [];
        deleteNotices();
        setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: (items) => changed.push(...items) } });
        enter(first, exit, true);
        const [receiver] = carried(first);
        expect(receiver.matchUpStatus).toBe(matchUpStatus);
        expect(changed.map(({ matchUp }) => matchUp.matchUpId)).toContain(receiver.matchUpId);
        if (!neighbourFirst) enter(second, { winningSide: 1 });
        expect(standing()).toStrictEqual(expected);
      },
    );

    it('protects a played receiver when explicitly asked to start carrying', () => {
      generate(drawType);
      const first = main(1, 1).matchUpId;
      enter(first, exit, false);
      enter(main(1, 2).matchUpId, { winningSide: 1 });
      const receiver = matchOf([loserOf(1), loserOf(2)]);
      enter(
        receiver.matchUpId,
        mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome,
      );
      const before = structuredClone(storedRecord());
      const refused = attempt(first, exit, true);
      expect(refused).toMatchObject({
        error: CANNOT_CHANGE_OUTCOME,
        context: { blockingMatchUpId: receiver.matchUpId },
      });
      expect(storedRecord()).toStrictEqual(before);
      expect(carried(first)).toStrictEqual([]);
      enter(first, exit);
    });

    describe.each([true, false])('the neighbouring match played first: %s', (neighbourFirst) => {
      it('stays carried when the flag is left out', () => {
        const matchUpId = carry(neighbourFirst);
        const before = standing();
        enter(matchUpId, exit);
        expect(standing()).toStrictEqual(before);
      });

      it('stays carried when the flag is set again', () => {
        const matchUpId = carry(neighbourFirst);
        const before = standing();
        enter(matchUpId, exit, true);
        expect(standing()).toStrictEqual(before);
      });

      it('is withdrawn by a flag of false, as if the exit had never been carried', () => {
        // a draw in which the same two results were entered and the exit was not carried
        generate(drawType);
        enter(main(1, 1).matchUpId, exit, false);
        enter(main(1, 2).matchUpId, { winningSide: 1 });
        const expected = standing();

        const matchUpId = carry(neighbourFirst);
        enter(matchUpId, exit, false);

        expect(carried(matchUpId)).toEqual([]);
        const reopened = matchOf([loserOf(1), loserOf(2)]);
        expect(reopened.matchUpStatus).toBe(TO_BE_PLAYED);
        expect(reopened.winningSide).toBeUndefined();
        expect(standing()).toStrictEqual(expected);
      });
    });

    it('withdraws only its own carry: a neighbouring carried exit stays', () => {
      generate(drawType);
      const [first, second] = [main(1, 1).matchUpId, main(1, 2).matchUpId];
      enter(first, exit, true);
      enter(second, exit, true);
      enter(first, exit, false);
      expect(carried(first)).toEqual([]);
      expect(carried(second).length).toBeGreaterThan(0);
      // the first match's loser now wins the match the neighbour's loser left
      const next = matchOf([loserOf(1), loserOf(2)]);
      expect(next.matchUpStatus).toBe(matchUpStatus);
      expect(next.sides?.find((side) => side.sideNumber === next.winningSide)?.participantId).toBe(loserOf(1));
    });

    it('is refused, and changes nothing, once the player it advanced has a result further on', () => {
      const matchUpId = carry(true);
      const advanced = loserOf(2);
      enter(main(1, 3).matchUpId, { winningSide: 1 });
      enter(main(1, 4).matchUpId, { winningSide: 1 });
      // the next match the advanced player is in, beyond the one the exit gave them
      const awarded = matchOf([loserOf(1), advanced]);
      const playOn = (max: number) => {
        for (let round = 0; round < max; round++) {
          const next = matches().find(
            (m) =>
              m.matchUpId !== awarded.matchUpId &&
              m.stage !== MAIN &&
              m.matchUpStatus === TO_BE_PLAYED &&
              m.sides?.some((side) => side.participantId === advanced),
          );
          if (next?.sides?.every((side) => side.participantId)) return next;
          // an opponent still has to come from another match
          const open = defined(
            matches().find(
              (m) =>
                m.matchUpStatus === TO_BE_PLAYED &&
                m.sides?.every((side) => side.participantId && side.participantId !== advanced),
            ),
            'a match to play',
          );
          enter(open.matchUpId, { winningSide: 1 });
        }
        return undefined;
      };
      const next = defined(playOn(6), 'a later match for the advanced player');
      const side = defined(next.sides?.find((s) => s.participantId === advanced)?.sideNumber);
      enter(next.matchUpId, { winningSide: side });

      const before = structuredClone(storedRecord());
      const refused = attempt(matchUpId, exit, false);

      expect(refused.success).toBeUndefined();
      expect(refused.error).toBeDefined();
      expect(storedRecord()).toStrictEqual(before);
      expect(carried(matchUpId).length).toBeGreaterThan(0);

      // with the flag left out the same entry is no request to withdraw, and is accepted
      const kept = standing();
      enter(matchUpId, exit);
      expect(standing()).toStrictEqual(kept);
    });
  });
});
