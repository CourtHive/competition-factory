import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { getTournamentRecords } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { COMPASS, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';

/**
 * AN ENTERED RESULT HOLDS THOSE WHO ARE IN IT. A correction that would take a competitor out of a later matchUp with an
 * entered result is refused until that result is cleared. A result that was only produced or carried there holds nobody.
 */
const drawId = 'entered-result-holds';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const drawn = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.collectionId);
const first = (roundPosition: number) =>
  defined(
    drawn().find(
      (m) =>
        ['Main', 'East'].includes(m.structureName ?? '') && m.roundNumber === 1 && m.roundPosition === roundPosition,
    ),
  );
const consolation = () =>
  defined(drawn().find((m) => ['Consolation', 'West'].includes(m.structureName ?? '') && m.roundNumber === 1));
const next = () => defined(drawn().find((m) => m.matchUpId === consolation().winnerMatchUpId));
const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
  playFixtureResult({
    ...(propagateExitStatus === undefined ? {} : { propagateExitStatus }),
    matchUpId,
    outcome,
    drawId,
  });
const accept = (...args: Parameters<typeof enter>) => expect(enter(...args).success).toBe(true);
const refuse = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) => {
  const before = canonicalJson(getTournamentRecords());
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId,
      outcome,
      propagateExitStatus,
      ...(outcome.winningSide && !outcome.matchUpStatus && { disableAutoCalc: true }),
    }).error,
  ).toEqual(CANNOT_CHANGE_OUTCOME);
  expect(canonicalJson(getTournamentRecords())).toEqual(before);
};
const standing = () =>
  drawn().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.sideExitProvenance,
    m.sides?.map((side) => [side.participantId, side.bye]),
  ]);

const won: MatchUpOutcome = { winningSide: 1 };
const carried: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 1 };
const cleared: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined };

function generate(eventType: string, drawType: DrawTypeUnion) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType, ...(eventType === TEAM && { tieFormat }) } as any],
    nonRandom: 1,
    setState: true,
  });
  if (eventType === TEAM) attachTeamLineUps(drawId);
}

describe.each([COMPASS, FEED_IN_CHAMPIONSHIP] as const)('%s', (drawType) => {
  // the opponent of the defaulted team is sent on, to a match with a result on one line
  it.each([
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ['a played line', won],
  ] as [string, MatchUpOutcome][])('teams: %s entered on one line further on', (_name, outcome) => {
    const corrections: [MatchUpOutcome, boolean | undefined][] = [
      [won, true],
      [won, false],
      [won, undefined],
    ];
    for (const [correction, carry] of corrections) {
      generate(TEAM, drawType);
      accept(first(1).matchUpId, won, true);
      accept(first(3).matchUpId, won, true);
      accept(first(4).matchUpId, won, true);
      accept(first(2).matchUpId, correction, carry);
      const fresh = standing();

      generate(TEAM, drawType);
      accept(first(1).matchUpId, won, true);
      accept(first(3).matchUpId, won, true);
      accept(first(4).matchUpId, won, true);
      accept(first(2).matchUpId, carried, true);
      const other = drawn().find(
        (m) =>
          m.loserMatchUpId === next().matchUpId ||
          (m.winnerMatchUpId === next().matchUpId && m.matchUpId !== consolation().matchUpId),
      );
      // both teams are there before a line is played
      accept(defined(other).matchUpId, won, true);
      const line = defined(next().tieMatchUps?.[2]).matchUpId;
      accept(line, outcome, true);
      refuse(first(2).matchUpId, correction, carry);

      accept(line, { matchUpStatus: TO_BE_PLAYED });
      accept(defined(other).matchUpId, cleared);
      accept(first(2).matchUpId, correction, carry);
      expect(standing()).toEqual(fresh);
    }
  });

  it.each([SINGLES, TEAM])('%s: a loser with an entered result is not put out of it', (eventType) => {
    generate(eventType, drawType);
    accept(first(1).matchUpId, won, true);
    accept(first(2).matchUpId, carried, true);
    const fresh = standing();

    generate(eventType, drawType);
    accept(first(1).matchUpId, won, true);
    accept(first(2).matchUpId, carried, false);
    accept(consolation().matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    refuse(first(2).matchUpId, carried, true);

    accept(consolation().matchUpId, cleared);
    accept(first(2).matchUpId, carried, true);
    expect(standing()).toEqual(fresh);
  });

  it.each([SINGLES, TEAM])('%s: a walkover that was only carried further on holds nobody', (eventType) => {
    generate(eventType, drawType);
    accept(first(1).matchUpId, carried, true);
    accept(first(2).matchUpId, won, true);
    const fresh = standing();

    generate(eventType, drawType);
    accept(first(1).matchUpId, carried, true);
    accept(first(2).matchUpId, carried, true);
    accept(first(2).matchUpId, won, true);
    expect(standing()).toEqual(fresh);
  });
});
