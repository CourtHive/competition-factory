import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { getTournamentRecords } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import type { MatchUp, Tournament } from '@Types/tournamentTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  ADAPTIVE,
  COMPASS,
  CONTAINER,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_R16,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
  PAGE_PLAYOFF,
  PLAYOFF,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

afterEach(() => vi.restoreAllMocks());

const drawId = 'linked-teams';
const stored = () => Object.values(getTournamentRecords())[0] as Tournament;

function setup(
  drawType: string,
  participantsCount = 4,
  format: 'DOMINANT_DUO' | 'COLLEGE_D3' | 'USTA_COLLEGE' = 'DOMINANT_DUO',
) {
  const structureOptions = {
    groupSize: 4,
    playoffGroups: [
      { finishingPositions: [1, 2], structureName: 'Gold', drawType: PLAYOFF },
      { finishingPositions: [3, 4], structureName: 'Silver', drawType: PLAYOFF },
    ],
  };
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawType,
        drawSize: participantsCount <= 4 ? 4 : 8,
        participantsCount,
        eventType: TEAM,
        tieFormat: resolveTieFormat(format),
        ...(drawType === ROUND_ROBIN_WITH_PLAYOFF ? { structureOptions } : {}),
      },
    ],
    nonRandom: 400101,
    setState: true,
  });
  expect(result.success).toBe(true);
  expect(drawInvariants(stored())).toEqual([]);
  const before = structuredClone(stored());
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  expect(drawInvariants(stored(), before)).toEqual([]);
}

function at(name: string, round = 1, position = 1) {
  const s = stored().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  if (!s || s.structureType === CONTAINER) throw Error(name);
  const m = s.matchUps?.find((m) => m.roundNumber === round && m.roundPosition === position);
  if (!m) throw Error([name, round, position].join('/'));
  return m;
}

function win(matchUp: MatchUp, winningSide = 1) {
  const before = structuredClone(stored());
  const result = playFixtureResult({ drawId, matchUpId: matchUp.matchUpId, outcome: { winningSide } });
  expect(result.success).toBe(true);
  expect(drawInvariants(stored(), before)).toEqual([]);
}

function decide(matchUp: MatchUp, winningSide: number, required = 2) {
  const singles = matchUp.tieMatchUps!.filter((line) => line.matchUpType === SINGLES);
  for (const line of singles.slice(0, required)) win(line, winningSide);
}

function bothTeams(name: string) {
  const target = at(name);
  expect(target.sides).toHaveLength(2);
  for (const side of target.sides!) expect(side.lineUp?.length).toBeGreaterThan(0);
}

// Both sources have roundPosition 1. The second arrival must keep the first team's lineup intact.
it.each([
  ['DOMINANT_DUO', 2],
  ['COLLEGE_D3', 5],
  ['USTA_COLLEGE', 4],
] as const)('a deciding %s line carries the loser to the available side', (format, wins) => {
  setup(PAGE_PLAYOFF, 4, format);
  const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
  win(at('Eliminator'), 2);
  const first = structuredClone(at('Qualifier 2').sides?.find((s) => s.sideNumber === 1)?.lineUp);
  expect(first?.length).toBeGreaterThan(0);
  decide(at('Qualifier 1'), 2, wins);
  expect(record).not.toHaveBeenCalled();
  expect(at('Qualifier 1').winningSide).toBe(2);
  bothTeams('Qualifier 2');
  expect(at('Qualifier 2').sides?.find((s) => s.sideNumber === 1)?.lineUp).toStrictEqual(first);
});

it('also carries the losing team when the qualifier finishes first', () => {
  setup(PAGE_PLAYOFF);
  decide(at('Qualifier 1'), 1);
  win(at('Eliminator'), 2);
  bothTeams('Qualifier 2');
});

it('a direct dual places the same two teams without a deciding line', () => {
  setup(PAGE_PLAYOFF);
  win(at('Eliminator'), 2);
  win(at('Qualifier 1'), 2);
  bothTeams('Qualifier 2');
});

// The other draws with two loser feeds share a source round. Finish position 2 first.
it.each([
  [ADAPTIVE, 'East', 'West'],
  [COMPASS, 'East', 'West'],
  [OLYMPIC, 'East', 'West'],
  [CURTIS_CONSOLATION, 'Main', 'Play Off'],
  [DOUBLE_ELIMINATION, 'Main', 'Backdraw'],
  [PLAYOFF, '1-4', '3-4'],
  [FEED_IN_CHAMPIONSHIP, 'Main', 'Consolation'],
  [FEED_IN_CHAMPIONSHIP_TO_SF, 'Main', 'Consolation'],
  [FEED_IN_CHAMPIONSHIP_TO_QF, 'Main', 'Consolation'],
  [FEED_IN_CHAMPIONSHIP_TO_R16, 'Main', 'Consolation'],
  [FIRST_MATCH_LOSER_CONSOLATION, 'Main', 'Consolation'],
  [FIRST_ROUND_LOSER_CONSOLATION, 'Main', 'Consolation'],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 'Main', 'Consolation'],
] as const)('%s places both consolation lineups in reverse order', (drawType, source, target) => {
  setup(drawType);
  decide(at(source, 1, 2), 1);
  decide(at(source), 2);
  bothTeams(target);
});

it('two playoff losers carry their lineups after the groups finish', () => {
  setup(ROUND_ROBIN_WITH_PLAYOFF, 8);
  const group = stored().events![0].drawDefinitions![0].structures!.find((s) => s.structureType === CONTAINER);
  if (group?.structureType !== CONTAINER) throw Error('missing groups');
  for (const s of group.structures) {
    if (s.structureType !== CONTAINER) for (const m of s.matchUps ?? []) win(m);
  }
  const before = structuredClone(stored());
  const placement = engine.automatedPlayoffPositioning({
    drawId,
    structureId: group.structureId,
    random: () => 0.314159,
  });
  expect(placement.success).toBe(true);
  expect(drawInvariants(stored(), before)).toEqual([]);
  decide(at('Silver', 1, 2), 1);
  decide(at('Silver'), 2);
  bothTeams('7-8');
});

it.each([1, 2])('a deciding line sends both finalists to the Decider with side %i winning', (winningSide) => {
  setup(DOUBLE_ELIMINATION, 3);
  win(at('Main', 1, 2));
  win(at('Main', 2));
  win(at('Backdraw', 2));
  decide(at('Main', 3), winningSide);
  bothTeams('Decider');
});
// Removing a singles assignment makes the carried lineup distinguishable from the draw default.
it('carries the lineup used by the losing team, including an unassigned line', () => {
  setup(PAGE_PLAYOFF, 4, 'COLLEGE_D3');
  win(at('Eliminator'), 2);
  const line = at('Qualifier 1')
    .tieMatchUps!.filter((m) => m.matchUpType === SINGLES)
    .at(-1)!;
  const { matchUp } = engine.findMatchUp({ drawId, matchUpId: line.matchUpId });
  const participantId = matchUp?.sides?.find((side) => side.sideNumber === 1)?.participantId;
  expect(participantId).toBeTruthy();
  const before = structuredClone(stored());
  expect(engine.removeTieMatchUpParticipantId({ drawId, tieMatchUpId: line.matchUpId, participantId }).success).toBe(
    true,
  );
  expect(drawInvariants(stored(), before)).toEqual([]);
  decide(at('Qualifier 1'), 2, 5);
  bothTeams('Qualifier 2');
  const carried = at('Qualifier 2').sides!.find((side) => side.sideNumber === 2)!.lineUp!;
  const assignments = carried.flatMap((player) => player.collectionAssignments ?? []);
  expect(
    assignments.some((a) => a.collectionId === line.collectionId && a.collectionPosition === line.collectionPosition),
  ).toBe(false);
});
