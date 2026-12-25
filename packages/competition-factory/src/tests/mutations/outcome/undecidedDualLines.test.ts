import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { drawId, frozenInstant, stored } from './clearRecord';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_WALKOVER, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const played = (winningSide: 1 | 2): MatchUpOutcome =>
  defined(mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome);
const cleared: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
const unfinished: MatchUpOutcome = {
  score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] },
  matchUpStatus: IN_PROGRESS,
};

type Entry = [line: number, outcome: MatchUpOutcome];

// Each row: the lines entered, the line changed, and the lines that stand after it.
const rows: [string, Entry[], Entry, Entry[]][] = [
  ['clearing a line that was never played', [], [0, cleared], []],
  ['clearing the only result', [[0, played(1)]], [0, cleared], []],
  ['clearing the only walkover', [[0, { matchUpStatus: WALKOVER, winningSide: 1 }]], [0, cleared], []],
  ['clearing a double walkover', [[0, { matchUpStatus: DOUBLE_WALKOVER }]], [0, cleared], []],
  ['clearing an unfinished score', [[0, unfinished]], [0, cleared], []],
  [
    'clearing one of two results',
    [
      [0, played(1)],
      [1, played(2)],
    ],
    [0, cleared],
    [[1, played(2)]],
  ],
  ['entering an unfinished score', [], [0, unfinished], [[0, unfinished]]],
  ['finishing an unfinished score', [[0, unfinished]], [0, played(2)], [[0, played(2)]]],
  [
    'replacing an unfinished score with a double walkover',
    [[0, unfinished]],
    [0, { matchUpStatus: DOUBLE_WALKOVER }],
    [[0, { matchUpStatus: DOUBLE_WALKOVER }]],
  ],
];

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

/** The stored first dual without its stamps, which every write advances. */
function dual(matchUpId: string) {
  const { updatedAt, tieMatchUps, ...rest } = structuredClone(stored(matchUpId));
  return { ...rest, tieMatchUps: tieMatchUps?.map(({ updatedAt: _stamp, ...line }) => line) };
}

describe.each([SINGLE_ELIMINATION, COMPASS, ROUND_ROBIN])(
  'a line changes while its dual is undecided in %s',
  (drawType) => {
    it.each(rows)('%s leaves the dual as its standing lines make it', (_name, before, [line, outcome], standing) => {
      setClock(frozenInstant);
      const tieFormat = {
        winCriteria: { valueGoal: 2 },
        collectionDefinitions: [
          {
            matchUpFormat: 'SET3-S:6/TB7',
            collectionName: 'Singles',
            collectionId: 'singles',
            matchUpType: SINGLES,
            matchUpCount: 3,
            matchUpValue: 1,
          },
        ],
      };
      const generated = mocks.generateTournamentRecord({
        drawProfiles: [{ drawId, drawType, drawSize: 4, eventType: TEAM, tieFormat }],
        nonRandom: 400102,
        setState: true,
      });
      expect(generated.success).toBe(true);
      engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
      const unplayed = structuredClone(engine.getTournament().tournamentRecord);
      const matches = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
      const id = defined(matches.find((m) => m.tieMatchUps && m.sides?.every((side) => side.participantId))).matchUpId;
      const write = ([index, entered]: Entry) => {
        const { matchUpId } = defined(stored(id).tieMatchUps)[index];
        const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(entered) });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
      };
      standing.forEach(write);
      const fresh = dual(id);

      expect(engine.setState(unplayed, false).success).toBe(true);
      before.forEach(write);
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      write([line, outcome]);
      expect(recorder).not.toHaveBeenCalled();
      expect(dual(id)).toStrictEqual(fresh);
      if (!standing.length) {
        expect(stored(id).matchUpStatus).toBe(TO_BE_PLAYED);
        expect(Object.hasOwn(stored(id), 'score')).toBe(false);
      }
    });
  },
);
