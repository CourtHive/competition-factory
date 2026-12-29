import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { getTournamentRecords } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * A RESULT NEEDS A KNOWN OPPONENT. While one still has to come from another matchUp nobody can win, whatever the scoring
 * policy requires. The participant present can be out, for whoever arrives. A place without a name can be scored where
 * participants are not required.
 */
const drawId = 'known-opponent';
const at = (structureName: string, roundNumber: number, roundPosition: number) =>
  defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find(
        (m) =>
          !m.collectionId &&
          m.structureName === structureName &&
          m.roundNumber === roundNumber &&
          m.roundPosition === roundPosition,
      ),
  );
const present = (matchUp: ReturnType<typeof at>) => matchUp.sides?.filter((side) => side.participantId).length;
const enter = (matchUp: ReturnType<typeof at>, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
  playFixtureResult({ matchUpId: matchUp.matchUpId, propagateExitStatus, outcome, drawId });

function generate(eventType: string, drawProfile: object, requireParticipantsForScoring = false) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP, drawId, eventType, ...drawProfile } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring } } });
}
function refused(matchUp: ReturnType<typeof at>, outcome: MatchUpOutcome) {
  const before = canonicalJson(getTournamentRecords());
  expect(enter(matchUp, outcome).error).toEqual(MISSING_ASSIGNMENTS);
  expect(canonicalJson(getTournamentRecords())).toEqual(before);
}

const games = mocks.generateOutcomeFromScoreString({ scoreString: '6-1', winningSide: undefined }).outcome.score;

describe.each([SINGLES, DOUBLES, TEAM])('%s', (eventType) => {
  const forThePresent: [string, MatchUpOutcome][] = [
    ['a win', { winningSide: 1 }],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ['a default', { matchUpStatus: DEFAULTED, winningSide: 1 }],
    ['a retirement', { matchUpStatus: RETIRED, winningSide: 1 }],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
    ['a double default', { matchUpStatus: DOUBLE_DEFAULT }],
  ];

  it.each(forThePresent)('%s is refused before the opponent is known, and accepted afterwards', (_name, outcome) => {
    generate(eventType, {});
    expect(present(at('Main', 2, 1))).toBe(0);
    refused(at('Main', 2, 1), outcome);
    expect(enter(at('Main', 1, 1), { winningSide: 1 }).success).toBe(true);
    expect(present(at('Main', 2, 1))).toBe(1);
    refused(at('Main', 2, 1), outcome);
    refused(at('Consolation', 1, 1), outcome);
    expect(enter(at('Main', 1, 2), { winningSide: 1 }).success).toBe(true);
    expect(enter(at('Main', 2, 1), outcome).success).toBe(true);
  });

  it.each([WALKOVER, DEFAULTED] as const)('a %s against the one present goes to whoever arrives', (matchUpStatus) => {
    generate(eventType, {});
    expect(enter(at('Main', 1, 1), { winningSide: 1 }).success).toBe(true);
    expect(enter(at('Main', 2, 1), { matchUpStatus, winningSide: 2 }).success).toBe(true);
    expect(at('Main', 2, 1).winningSide).toBeUndefined();
    expect(enter(at('Main', 1, 2), { winningSide: 1 }).success).toBe(true);
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus, winningSide: 2 });
  });

  it('an opponent who will never come is not awaited', () => {
    generate(eventType, {});
    expect(enter(at('Main', 1, 1), { winningSide: 1 }).success).toBe(true);
    expect(enter(at('Main', 1, 2), { matchUpStatus: DOUBLE_WALKOVER }).success).toBe(true);
    const won = at('Main', 2, 1);
    expect(won).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    expect(enter(won, { matchUpStatus: WALKOVER, winningSide: 1 }).success).toBe(true);
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  });

  it('a place behind a BYE that waits itself is awaited', () => {
    generate(eventType, {});
    // nobody has reached the consolation: its second round is fed by the first, and by the second round of the main draw
    expect(present(at('Consolation', 2, 1))).toBe(0);
    refused(at('Consolation', 2, 1), { winningSide: 1 });
  });
});

it('games are refused without a winner too', () => {
  generate(SINGLES, {});
  expect(enter(at('Main', 1, 1), { winningSide: 1 }).success).toBe(true);
  refused(at('Main', 2, 1), { score: games });
});

it('a result that stands can always be cleared', () => {
  generate(SINGLES, {});
  expect(enter(at('Main', 1, 1), { winningSide: 1 }).success).toBe(true);
  expect(enter(at('Main', 2, 1), { matchUpStatus: WALKOVER, winningSide: 2 }).success).toBe(true);
  expect(enter(at('Main', 2, 1), { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }).success).toBe(true);
});

it.each([true, false])('a first round place with no name yet (participants required: %s)', (required) => {
  generate(SINGLES, { drawType: SINGLE_ELIMINATION, drawSize: 4, automated: false }, required);
  expect(present(at('Main', 1, 1))).toBe(0);
  expect(!!enter(at('Main', 1, 1), { winningSide: 1 }).success).toBe(!required);
});
