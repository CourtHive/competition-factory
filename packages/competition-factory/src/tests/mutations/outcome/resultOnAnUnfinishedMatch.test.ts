import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  CANCELLED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  RETIRED,
  WALKOVER,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';

const drawId = 'unfinished';
const tieFormat = {
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpCount: 3,
      matchUpValue: 1,
      matchUpFormat: FORMAT_STANDARD,
    },
  ],
  winCriteria: { valueGoal: 2 },
};
const generate = (drawType: string, eventType: string) =>
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType, ...(eventType === TEAM ? { tieFormat } : {}) } as any],
    nonRandom: 1,
    setState: true,
  });
const all = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const first = (roundPosition: number) =>
  defined(
    all().find(
      (m) =>
        !m.collectionId &&
        m.roundNumber === 1 &&
        m.roundPosition === roundPosition &&
        ['Main', 'East'].includes(m.structureName ?? ''),
    ),
  );
const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  expect(engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId }).success).toBe(true);
  expect(recorded).not.toHaveBeenCalled();
};
const picture = () =>
  all()
    .map((m) => [
      `${m.structureName} ${m.roundNumber}/${m.roundPosition} ${m.collectionPosition}`,
      m.matchUpStatus,
      m.matchUpStatusCode,
      m.winningSide,
      m.score?.scoreStringSide1,
      m.sides?.map((side) => [side.participantId, !!side.bye]),
      m.sideExitProvenance,
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
const won = (winningSide: 1 | 2): MatchUpOutcome =>
  mocks.generateOutcomeFromScoreString({ matchUpFormat: FORMAT_STANDARD, scoreString: '6-1 6-1', winningSide }).outcome;

afterEach(() => vi.restoreAllMocks());

const DRAWS = [FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION, DOUBLE_ELIMINATION, COMPASS];
const UNFINISHED = [INCOMPLETE, ABANDONED, CANCELLED] as const;
const cases = DRAWS.flatMap((drawType) => UNFINISHED.map((status) => ({ drawType, status })));

describe.each(cases)('$drawType: a match called $status', ({ drawType, status }) => {
  const results: [string, MatchUpOutcome][] = [
    ['a win', won(2)],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } }],
    ['a default', { matchUpStatus: DEFAULTED, winningSide: 1 }],
    ['a retirement', { ...won(1), matchUpStatus: RETIRED }],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ];
  it.each(results)('takes %s as if it had never been called that', (_label, outcome) => {
    const played = (called: boolean) => {
      generate(drawType, SINGLES);
      // the other first-round loser is there already, by an exit of their own
      enter(first(2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
      if (called) enter(first(1).matchUpId, { matchUpStatus: status, matchUpStatusCode: 'OA' });
      enter(first(1).matchUpId, outcome);
      return picture();
    };
    expect(played(true)).toEqual(played(false));
  });

  it('takes the lines of a team match', () => {
    const played = (called: boolean) => {
      generate(drawType, TEAM);
      const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
      engine.attachPolicies({ policyDefinitions });
      if (called) enter(first(1).matchUpId, { matchUpStatus: status, matchUpStatusCode: 'OA' });
      const lines = first(1).tieMatchUps ?? [];
      enter(lines[0].matchUpId, won(2));
      enter(lines[1].matchUpId, won(2));
      if (called && status !== INCOMPLETE) {
        expect(first(1)).toMatchObject({ matchUpStatus: status, matchUpStatusCode: 'OA' });
        enter(first(1).matchUpId, { matchUpStatus: TO_BE_PLAYED });
      }
      expect(first(1).winningSide).toBe(2);
      return picture();
    };
    expect(played(true)).toEqual(played(false));
  });
});

it('two players who both default leave no points behind', () => {
  generate(SINGLE_ELIMINATION, SINGLES);
  const { matchUpId } = first(1);
  enter(matchUpId, won(1));
  enter(matchUpId, { matchUpStatus: ABANDONED });
  expect(first(1).score?.scoreStringSide1).toBe('6-1 6-1');
  enter(matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(first(1).score?.scoreStringSide1).toBeFalsy();
  expect(first(1).winningSide).toBeUndefined();
});
