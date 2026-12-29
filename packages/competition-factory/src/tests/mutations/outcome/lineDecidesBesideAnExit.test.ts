import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  DOUBLE_ELIMINATION,
  COMPASS,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

const drawId = 'line-decides-beside-an-exit';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};

const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const first = (roundPosition: number) =>
  defined(duals().find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === roundPosition));
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  expect(playFixtureResult({ propagateExitStatus: true, matchUpId, outcome, drawId }).success).toBe(true);
const results = () =>
  duals().map((m) => [
    m.matchUpId,
    m.matchUpStatus,
    m.winningSide,
    m.drawPositions,
    (m.sides ?? []).map((side) => side.participantId ?? !!side.bye),
  ]);
/** the players a team has in each match it stands in past the first round */
const lineUps = (participantId?: string) =>
  duals()
    .filter((m) => m.stage !== 'MAIN' || m.roundNumber !== 1)
    .flatMap((m) => (m.sides ?? []).filter((side) => side.participantId === participantId))
    .map((side) => side.lineUp?.length);

afterEach(() => vi.restoreAllMocks());

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, DOUBLE_ELIMINATION, COMPASS, OLYMPIC])(
  '%s',
  (drawType) => {
    function prepare(beside: MatchUpOutcome) {
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
        nonRandom: 1,
        setState: true,
      });
      engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
      generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
      enter(first(2).matchUpId, beside);
    }

    describe.each([
      ['the loser of the match beside it brought a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
      ['the match beside it was a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
      ['the match beside it was a double default', { matchUpStatus: DOUBLE_DEFAULT }],
    ] as [string, MatchUpOutcome][])('%s', (_name, beside) => {
      it.each([1, 2] as const)('side %s wins by its lines as it does by a result on the team match', (winningSide) => {
        prepare(beside);
        enter(first(1).matchUpId, { winningSide });
        const expected = results();

        prepare(beside);
        const recorder = vi.spyOn(recording, 'recordWholeCall');
        const [one, two] = defined(first(1).tieMatchUps);
        enter(one.matchUpId, { winningSide });
        enter(two.matchUpId, { winningSide });
        expect(recorder).not.toHaveBeenCalled();
        expect(results()).toEqual(expected);
        const winner = first(1).sides?.find((side) => side.sideNumber === winningSide)?.participantId;
        expect(lineUps(winner)[0]).toBe(3);
      });
    });
  },
);

it.each([1, 2] as const)('the losing team goes on past a BYE with its line-up (side %s wins)', (winningSide) => {
  const policyDefinitions = { progression: { doubleExitPropagateBye: false } };
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, eventType: TEAM, tieFormat, drawId } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
  const play = (matchUpId: string, outcome: MatchUpOutcome) =>
    expect(engine.setMatchUpStatus({ policyDefinitions, matchUpId, outcome, drawId }).success).toBe(true);
  play(first(2).matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const [one, two] = defined(first(1).tieMatchUps);
  play(one.matchUpId, { winningSide });
  play(two.matchUpId, { winningSide });
  expect(recorder).not.toHaveBeenCalled();
  const loser = first(1).sides?.find((side) => side.sideNumber !== winningSide)?.participantId;
  const reached = lineUps(loser);
  expect(reached.length).toBeGreaterThan(1);
  expect(reached.every((players) => players === 3)).toBe(true);
});
