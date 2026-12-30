import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

const drawId = 'produced-double-walkover';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const doubleWalkover: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };

afterEach(() => engine.reset());

/** the matches of the draw; in a team draw the team matches, not their lines */
const matches = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.matchUpTieId);
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    matches().find((m) => m.stage === MAIN && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );
const participants = (match: HydratedMatchUp) => (match.sides ?? []).map((side) => side.participantId).filter(Boolean);

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const flag = propagateExitStatus === undefined ? {} : { propagateExitStatus };
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, ...flag });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

function generate(drawType: string, eventType: string, byes?: boolean) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType, ...(eventType === TEAM && { tieFormat }) }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  if (byes !== undefined) {
    const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: byes } };
    expect(engine.attachPolicies({ policyDefinitions }).success).toBe(true);
  }
  if (eventType === TEAM) attachTeamLineUps(drawId);
}

/** what every match holds, read by place */
const standing = () =>
  matches()
    .map((m) => ({
      at: [m.structureName, m.roundNumber, m.roundPosition].join(' '),
      participants: m.sides?.map((side) => side.participantId),
      status: m.matchUpStatus,
      winner: m.winningSide,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

const doubleWalkovers = (entered: string[]) => {
  const all = matches().filter((m) => m.matchUpStatus === DOUBLE_WALKOVER);
  return {
    entered: all.filter((m) => entered.includes(m.matchUpId)),
    produced: all.filter((m) => !entered.includes(m.matchUpId)),
  };
};

const shapes = [SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS].flatMap((drawType) =>
  [SINGLES, TEAM].flatMap((eventType) =>
    [undefined, true, false].map((byes) => ({ drawType, eventType, byes, placed: String(byes) })),
  ),
);

describe.each(shapes)(
  '$drawType $eventType, BYEs placed for double exits: $placed',
  ({ drawType, eventType, byes }) => {
    describe.each([undefined, true, false])('entered with the carry flag %s', (flag) => {
      it('two entered double walkovers produce one without participants where their winners would meet', () => {
        const after = [
          [1, 2],
          [2, 1],
        ].map((order) => {
          generate(drawType, eventType, byes);
          const entered = order.map((roundPosition) => main(1, roundPosition).matchUpId);
          for (const matchUpId of entered) enter(matchUpId, doubleWalkover, flag);

          const next = main(2, 1);
          expect(next.matchUpStatus).toBe(DOUBLE_WALKOVER);
          expect(next.winningSide).toBeUndefined();
          expect(participants(next)).toEqual([]);

          const found = doubleWalkovers(entered);
          // an entered one keeps the two it was entered for
          expect(found.entered).toHaveLength(2);
          for (const match of found.entered) expect(participants(match)).toHaveLength(2);
          // every other one in the draw was produced, here or in a linked structure
          expect(found.produced.map((m) => m.matchUpId)).toContain(next.matchUpId);
          for (const match of found.produced) {
            expect(participants(match), `${match.structureName} ${match.roundNumber}/${match.roundPosition}`).toEqual(
              [],
            );
            expect(match.winningSide).toBeUndefined();
          }
          return standing();
        });
        // the order of entry leaves no trace
        expect(after[0]).toStrictEqual(after[1]);
      });

      it('a whole round of double walkovers produces them all the way to the final', () => {
        generate(drawType, eventType, byes);
        const entered = [1, 2, 3, 4].map((roundPosition) => main(1, roundPosition).matchUpId);
        for (const matchUpId of entered) enter(matchUpId, doubleWalkover, flag);
        for (const [roundNumber, roundPosition] of [
          [2, 1],
          [2, 2],
          [3, 1],
        ]) {
          const match = main(roundNumber, roundPosition);
          expect(match.matchUpStatus).toBe(DOUBLE_WALKOVER);
          expect(match.winningSide).toBeUndefined();
          expect(participants(match)).toEqual([]);
        }
        for (const match of doubleWalkovers(entered).produced) expect(participants(match)).toEqual([]);
      });

      it('the produced one goes when either entered one is cleared', () => {
        for (const cleared of [1, 2]) {
          const kept = 3 - cleared;
          // a draw holding only the double walkover that stays
          generate(drawType, eventType, byes);
          enter(main(1, kept).matchUpId, doubleWalkover, flag);
          const expected = standing();
          expect(main(2, 1).matchUpStatus).not.toBe(DOUBLE_WALKOVER);

          generate(drawType, eventType, byes);
          enter(main(1, kept).matchUpId, doubleWalkover, flag);
          enter(main(1, cleared).matchUpId, doubleWalkover, flag);
          expect(main(2, 1).matchUpStatus).toBe(DOUBLE_WALKOVER);
          enter(main(1, cleared).matchUpId, { matchUpStatus: TO_BE_PLAYED });

          expect(standing()).toStrictEqual(expected);
        }
      });
    });
  },
);

describe.each([SINGLES, TEAM])('%s: a double walkover entered where two winners met', (eventType) => {
  it('keeps both of them, unlike one produced on the same match', () => {
    generate(SINGLE_ELIMINATION, eventType);
    for (const roundPosition of [1, 2]) {
      const { matchUpId } = main(1, roundPosition);
      // a team wins through its lines, a player by a result on the match
      if (eventType === TEAM) {
        const lines = defined(main(1, roundPosition).tieMatchUps).slice(0, 2);
        for (const line of lines) enter(line.matchUpId, { winningSide: 1 });
      } else enter(matchUpId, { winningSide: 1 });
      expect(main(1, roundPosition).winningSide).toBe(1);
    }
    const seated = participants(main(2, 1));
    expect(seated).toHaveLength(2);

    enter(main(2, 1).matchUpId, doubleWalkover);

    const entered = main(2, 1);
    expect(entered.matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(entered.winningSide).toBeUndefined();
    expect(participants(entered)).toEqual(seated);
  });
});
