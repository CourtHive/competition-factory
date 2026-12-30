import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'withheld-exit';

afterEach(() => engine.reset());

const matches = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    matches().find((m) => m.stage === MAIN && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );
/** every match outside the first structure that records an exit arriving from this result */
const carried = (sourceMatchUpId: string) =>
  matches().filter((matchUp) => matchUp.stage !== MAIN && exitCarriedFrom({ sourceMatchUpId, matchUp }));

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const flag = propagateExitStatus === undefined ? {} : { propagateExitStatus };
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, ...flag });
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

const loserOf = (roundPosition: number, winningSide: number) =>
  defined(main(1, roundPosition).sides?.find((side) => side.sideNumber !== winningSide)?.participantId);
/** the match where the losers of the first two matches meet */
const meeting = (losers: string[]) =>
  defined(
    matches().find((m) => m.stage !== MAIN && losers.every((id) => m.sides?.some((side) => side.participantId === id))),
    'the match of the two losers',
  );

/** what every match holds, read by place */
const standing = () =>
  matches()
    .map((m) => ({
      at: [m.structureName, m.roundNumber, m.roundPosition].join(' '),
      players: m.sides?.map((side) => side.participantId),
      status: m.matchUpStatus,
      winner: m.winningSide,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS])('%s', (drawType) => {
  describe.each([WALKOVER, DEFAULTED] as const)('a %s entered without carrying it', (matchUpStatus) => {
    const withheld: MatchUpOutcome = { matchUpStatus, winningSide: 1 };

    it('lets its loser play on', () => {
      generate(drawType);
      const { matchUpId } = main(1, 1);
      enter(matchUpId, withheld, false);
      enter(main(1, 2).matchUpId, { winningSide: 1 });
      const losers = [loserOf(1, 1), loserOf(2, 1)];
      expect(carried(matchUpId)).toEqual([]);
      const next = meeting(losers);
      expect(next.matchUpStatus).toBe(TO_BE_PLAYED);
      expect(next.winningSide).toBeUndefined();
    });

    it.each([WALKOVER, DEFAULTED] as const)(
      'is not carried when the neighbouring %s is, whichever is entered first',
      (neighbourStatus) => {
        const neighbour: MatchUpOutcome = { matchUpStatus: neighbourStatus, winningSide: 1 };
        const after = [true, false].map((withheldFirst) => {
          generate(drawType);
          const [first, second] = [main(1, 1).matchUpId, main(1, 2).matchUpId];
          if (withheldFirst) enter(first, withheld, false);
          enter(second, neighbour, true);
          if (!withheldFirst) enter(first, withheld, false);

          expect(carried(first)).toEqual([]);
          expect(carried(second).length).toBeGreaterThan(0);
          // only the neighbour's loser has left: the other one wins their match
          const kept = loserOf(1, 1);
          const next = meeting([kept, loserOf(2, 1)]);
          expect(next.matchUpStatus).toBe(neighbourStatus);
          expect(next.sides?.find((side) => side.sideNumber === next.winningSide)?.participantId).toBe(kept);
          return standing();
        });
        expect(after[0]).toStrictEqual(after[1]);
      },
    );

    it('is not carried by later results entered with the flag set', () => {
      generate(drawType);
      const { matchUpId } = main(1, 1);
      enter(matchUpId, withheld, false);
      enter(main(1, 2).matchUpId, { winningSide: 1 }, true);
      enter(main(1, 3).matchUpId, { winningSide: 2 }, true);
      enter(main(1, 4).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, true);
      enter(main(2, 2).matchUpId, { winningSide: 1 }, true);

      expect(carried(matchUpId)).toEqual([]);
      const kept = loserOf(1, 1);
      const next = meeting([kept, loserOf(2, 1)]);
      expect(next.matchUpStatus).toBe(TO_BE_PLAYED);
      expect(next.winningSide).toBeUndefined();
      // and the loser can still play that match
      const side = defined(next.sides?.find((s) => s.participantId === kept)?.sideNumber);
      enter(next.matchUpId, { winningSide: side }, true);
      expect(meeting([kept, loserOf(2, 1)]).winningSide).toBe(side);
    });

    it('is not carried when the same result is entered again without the flag', () => {
      generate(drawType);
      const { matchUpId } = main(1, 1);
      enter(matchUpId, withheld, false);
      enter(main(1, 2).matchUpId, { winningSide: 1 }, true);
      const before = standing();
      enter(matchUpId, withheld);
      expect(carried(matchUpId)).toEqual([]);
      expect(standing()).toStrictEqual(before);
    });
  });
});
