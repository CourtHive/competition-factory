import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'keeps-its-line-up';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const enter = (roundPosition: number, outcome: MatchUpOutcome, propagateExitStatus: boolean) => {
  const { matchUpId } = defined(
    duals().find((m) => m.structureName === 'Main' && m.roundNumber === 1 && m.roundPosition === roundPosition),
  );
  expect(playFixtureResult({ propagateExitStatus, matchUpId, outcome, drawId }).success).toBe(true);
};
/** every team in every match, and whether it has a line-up there */
const seated = () =>
  new Map(
    duals().flatMap((m) =>
      (m.sides ?? [])
        .filter((side) => side.participantId)
        .map((side) => [`${m.matchUpId} ${side.participantId}`, !!side.lineUp?.length] as const),
    ),
  );

const changes: [string, MatchUpOutcome, boolean][] = [
  ['the same exit, not carried', { matchUpStatus: WALKOVER, winningSide: 1 }, false],
  ['a default, not carried', { matchUpStatus: DEFAULTED, winningSide: 1 }, false],
  ['a default, carried', { matchUpStatus: DEFAULTED, winningSide: 1 }, true],
  ['a played win', { winningSide: 1 }, false],
];

it.each(
  (
    [
      [DOUBLE_ELIMINATION, true],
      [FEED_IN_CHAMPIONSHIP, false],
    ] as const
  ).flatMap(([drawType, keepsDeclaredWin]) =>
    [false, true].flatMap((byes) => changes.map((change) => [drawType, byes, ...change, keepsDeclaredWin] as const)),
  ),
)('%s, carried past byes %s: a walkover changed to %s leaves line-ups where the team stays', (...args) => {
  const [drawType, byes, , outcome, carry, keepsDeclaredWin] = args;
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, participantsCount: 6, drawType, drawId, tieFormat, eventType: TEAM } as any],
    nonRandom: 1,
    setState: true,
  });

  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
  if (byes) enter(2, { matchUpStatus: DOUBLE_WALKOVER }, true);
  enter(3, { matchUpStatus: WALKOVER, winningSide: 1 }, true);

  const before = seated();
  // The retained team's line-up currently disappears at both Backdraw
  // seats after the two lines replace the walkover beside the BYE.
  if (keepsDeclaredWin && byes && !outcome.matchUpStatus) {
    const source = defined(
      duals().find((m) => m.structureName === 'Main' && m.roundNumber === 1 && m.roundPosition === 3),
    );
    expect(
      engine.setMatchUpStatus({ drawId, matchUpId: source.matchUpId, outcome, propagateExitStatus: carry }).success,
    ).toBe(true);
  } else enter(3, outcome, carry);
  const after = seated();
  const lost = [...before].filter(([key, lineUp]) => lineUp && after.get(key) === false);
  expect(lost).toEqual([]);
});
