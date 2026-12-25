import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawId, frozenInstant, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPLETED, DOUBLE_WALKOVER, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const played = (winningSide: 1 | 2): MatchUpOutcome =>
  defined(mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome);
const unfinished: MatchUpOutcome = {
  score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] },
  matchUpStatus: IN_PROGRESS,
};
const doubleExit: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };

// An entry without a line is the dual's own result.
type Entry = [line: number | undefined, outcome: MatchUpOutcome];
type Expected = { status: string; winner?: 1 | 2; tally: string; advances?: 1 | 2 };

const byLines: Entry[] = [
  [0, played(1)],
  [1, played(1)],
];
const declared: Entry = [undefined, { winningSide: 1 }];
const rows: [string, Entry[], Entry, Expected][] = [
  ['a double walkover takes the decision back', byLines, [0, doubleExit], { status: IN_PROGRESS, tally: '1-0' }],
  ['an unfinished score takes the decision back', byLines, [0, unfinished], { status: IN_PROGRESS, tally: '1-0' }],
  [
    'an unfinished line leaves the decision of the others',
    [...byLines, [2, played(2)]],
    [2, unfinished],
    { status: COMPLETED, winner: 1, tally: '2-0', advances: 1 },
  ],
  [
    'a line corrected to the declared winner keeps the winner',
    [declared, [0, played(2)], [1, played(1)]],
    [0, played(1)],
    { status: COMPLETED, winner: 1, tally: '2-0', advances: 1 },
  ],
  [
    'a deciding line replaces the winner declared on the dual',
    [declared, [0, played(2)]],
    [1, played(2)],
    { status: COMPLETED, winner: 2, tally: '0-2', advances: 2 },
  ],
  [
    'a deciding line replaces a walkover given to the dual',
    [
      [undefined, { matchUpStatus: WALKOVER, winningSide: 1 }],
      [0, played(2)],
    ],
    [1, played(2)],
    { status: COMPLETED, winner: 2, tally: '0-2', advances: 2 },
  ],
  [
    'a line played after a double walkover reopens the dual',
    [[undefined, doubleExit]],
    [0, played(2)],
    { status: IN_PROGRESS, tally: '0-1' },
  ],
  [
    'an unfinished line after a double walkover reopens the dual',
    [
      [0, played(1)],
      [undefined, doubleExit],
    ],
    [1, unfinished],
    { status: IN_PROGRESS, tally: '1-0' },
  ],
];

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

describe.each([SINGLE_ELIMINATION, COMPASS])('a line changes under a decided dual in %s', (drawType) => {
  it.each(rows)('%s', (_name, before, last, expected) => {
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
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const matches = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
    const dual = defined(matches().find((m) => m.tieMatchUps && m.roundNumber === 1 && m.roundPosition === 1));
    const teams = defined(dual.sides).map((side) => side.participantId);
    const write = ([line, outcome]: Entry) => {
      const matchUpId = line === undefined ? dual.matchUpId : defined(dual.tieMatchUps)[line].matchUpId;
      const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome) });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    };
    before.forEach(write);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    write(last);
    expect(recorder).not.toHaveBeenCalled();

    const after = stored(dual.matchUpId);
    expect(after.matchUpStatus).toBe(expected.status);
    expect(after.winningSide).toBe(expected.winner);
    expect(after.score?.scoreStringSide1).toBe(expected.tally);
    const seated = (matchUpId?: string) =>
      matches()
        .find((m) => m.matchUpId === matchUpId)
        ?.sides?.filter((side) => side.participantId)
        .map((side) => side.participantId);
    const [first, second] = teams;
    const winner = expected.advances === 2 ? second : first;
    const loser = expected.advances === 2 ? first : second;
    expect(seated(dual.winnerMatchUpId)).toEqual(expected.advances ? [winner] : []);
    if (dual.loserMatchUpId) expect(seated(dual.loserMatchUpId)).toEqual(expected.advances ? [loser] : []);
    // no exit of an earlier result is left on the duals beyond
    for (const matchUpId of [dual.winnerMatchUpId, dual.loserMatchUpId])
      if (matchUpId) expect(stored(matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  });
});
