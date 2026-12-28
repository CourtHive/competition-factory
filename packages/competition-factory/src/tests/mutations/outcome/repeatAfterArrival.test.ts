import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { isDeepStrictEqual } from 'node:util';
import { setClock } from '@Tools/clock';
import { draw, drawId, frozenInstant, snapshot, stored } from './clearRecord';

// constants and types
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { FEED_IN_CHAMPIONSHIP_TO_SF, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { DrawTypeUnion, MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

type Result = [round: number, position: number, side?: number, status?: MatchUpStatusUnion, carry?: boolean];
type Repeat = {
  nonRandom: number;
  count: number;
  drawType: DrawTypeUnion;
  prepare?: Result;
  early: Result;
  finish: Result[];
  repeat: Result;
  carried?: boolean;
  byes: boolean;
};
for (const eventType of [SINGLES, DOUBLES] as const) {
  const cases: Repeat[] = [
    {
      nonRandom: 740031,
      count: 8,
      drawType: SINGLE_ELIMINATION,
      byes: true,
      prepare: [1, 4, 1, DEFAULTED, true],
      early: [2, 2, 1, WALKOVER, true],
      finish: [
        [1, 3, 2, DEFAULTED, true],
        [3, 1, 1, WALKOVER, false],
      ],
      repeat: [2, 2, 1, WALKOVER, true],
    },
    {
      nonRandom: 740041,
      count: 5,
      drawType: SINGLE_ELIMINATION,
      byes: true,
      prepare: [1, 3, undefined, TO_BE_PLAYED, true],
      early: [2, 2, 1, DEFAULTED, true],
      finish: [
        [1, 3, 1, DEFAULTED, false],
        [2, 1, 1, undefined, true],
        [3, 1, 2],
      ],
      repeat: [2, 2, 1, WALKOVER],
    },
    {
      nonRandom: 740111,
      count: 6,
      drawType: SINGLE_ELIMINATION,
      byes: false,
      early: [2, 2, 1, WALKOVER, true],
      finish: [
        [1, 3, 2],
        [3, 1, 1, WALKOVER, true],
      ],
      repeat: [2, 2, 1, undefined, false],
    },
    ...[true, false].map((carried): Repeat => ({
      nonRandom: eventType === DOUBLES ? 740006 : 740009,
      count: 5,
      drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
      byes: false,
      early: [2, 1, 2, DEFAULTED],
      finish: [
        [2, 2, 1],
        [1, 2, 2, WALKOVER, true],
        [3, 1, 2, RETIRED],
      ],
      repeat: [2, 1, 2, WALKOVER, carried ? undefined : false],
      carried,
    })),
  ];

  it.each(cases)(
    `${eventType} winner entered again after the final, $nonRandom, carry $carried`,
    ({ nonRandom, count, drawType, byes, prepare, early, finish, repeat, carried }) => {
      setClock(frozenInstant);
      const policyDefinitions = {
        [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: true },
        [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: byes },
      };
      const drawProfiles = [{ eventType, drawId, drawSize: 8, participantsCount: count, drawType }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom, setState: true }).success).toBe(true);
      engine.attachPolicies({ policyDefinitions });
      const clean = structuredClone(storedRecord());
      const main = matchUpsOf(draw().structures![0])!;
      const id = ([round, position]: Result) =>
        main.find((m) => m.roundNumber === round && m.roundPosition === position)!.matchUpId;
      const play = (input: Result) => {
        const [, , winningSide, matchUpStatus, carry] = input;
        const outcome: MatchUpOutcome =
          matchUpStatus === TO_BE_PLAYED
            ? { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }
            : { winningSide, ...(matchUpStatus && { matchUpStatus }) };
        const { stack, ...result } = engine.setMatchUpStatus({
          drawId,
          matchUpId: id(input),
          policyDefinitions,
          outcome,
          ...(carry !== undefined && { propagateExitStatus: carry }),
        });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
        return result;
      };
      const source = id(early);
      const final = finish.at(-1)!;
      if (prepare) play(prepare);
      finish.slice(0, -1).forEach(play);
      // Both players are present on the fresh draw. The earlier award
      // carried its loss, so ask for that explicitly in this order.
      play(carried ? [repeat[0], repeat[1], repeat[2], repeat[3], true] : repeat);
      play(final);
      expect(stored(source)).not.toHaveProperty('sideExitProvenance');
      const fresh = snapshot().record;
      expect(engine.setState(clean).success).toBe(true);
      if (prepare) play(prepare);
      play(early);
      finish.forEach(play);
      expect(Object.values(stored(source).sideExitProvenance!).map((r) => r.sourceMatchUpId)).toEqual([source]);
      const before = snapshot();
      const original = structuredClone(stored(id(final)));
      const changed = new Set<string>();
      let announced = false;
      deleteNotices();
      setSubscriptions({
        subscriptions: {
          [MODIFY_DRAW_DEFINITION]: () => {
            announced = true;
          },
          [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
            batch.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
        },
      });
      const copy = vi.spyOn(recording, 'recordWholeCall');
      expect(play(repeat)).toStrictEqual({ success: true });
      expect(copy).not.toHaveBeenCalled();
      expect(stored(source)).not.toHaveProperty('sideExitProvenance');
      expect(stored(id(final))).toStrictEqual(original);
      const after = snapshot();
      expect(after.record).toStrictEqual(fresh);
      expect(announced).toBe(true);
      for (const [key, { content }] of after.entities) {
        if (key.startsWith('match ') && !isDeepStrictEqual(content, before.entities.get(key)?.content))
          expect(changed.has(key.slice(6)), key).toBe(true);
      }
    },
  );
}
