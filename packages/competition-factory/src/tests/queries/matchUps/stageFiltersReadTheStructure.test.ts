import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { beforeAll, describe, expect, it } from 'vitest';

// constants
import { DOUBLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import {
  CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  QUALIFYING,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

// A matchUp's stage and stageSequence are its structure's: a stored matchUp carries neither. The `stages` and
// `stageSequences` filters read them from the matchUp, so as matchUpFilters (applied to the stored matchUps, in
// context or not) they matched nothing. Every getter reads a matchUp with its structure, which answers both.

let drawId: string;
let eventId: string;
let mainStructureId: string;
// stage and stageSequence of every matchUp, from a read in context with no filter
let expected: Record<string, { stage: string; stageSequence: number }>;

beforeAll(() => {
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [{ structureProfiles: [{ drawSize: 8, qualifyingPositions: 4 }] }],
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        drawSize: 16,
      },
      { drawSize: 16, drawType: ROUND_ROBIN_WITH_PLAYOFF },
      { drawSize: 4, eventType: TEAM_EVENT },
      { drawSize: 8, eventType: DOUBLES_EVENT },
    ],
    setState: true,
  });
  [drawId] = result.drawIds;
  [eventId] = result.eventIds;
  mainStructureId = tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.find(({ stage }: any) => stage === MAIN).structureId;
  expected = Object.fromEntries(
    tournamentEngine
      .allTournamentMatchUps()
      .matchUps.map(({ matchUpId, stage, stageSequence }: any) => [matchUpId, { stage, stageSequence }]),
  );
});

const idsOf = (result: any): string[] =>
  (
    result.matchUps ?? [
      ...result.abandonedMatchUps,
      ...result.completedMatchUps,
      ...result.upcomingMatchUps,
      ...result.pendingMatchUps,
      ...result.byeMatchUps,
    ]
  )
    .map(({ matchUpId }: any) => matchUpId)
    .sort();

const getters: [string, () => Record<string, unknown>][] = [
  ['allTournamentMatchUps', () => ({})],
  ['allCompetitionMatchUps', () => ({})],
  ['allEventMatchUps', () => ({ eventId })],
  ['allDrawMatchUps', () => ({ drawId })],
  ['getAllDrawMatchUps', () => ({ drawId })],
  ['getAllStructureMatchUps', () => ({ drawId, structureId: mainStructureId })],
  ['tournamentMatchUps', () => ({})],
  ['getCompetitionMatchUps', () => ({})],
  ['eventMatchUps', () => ({ eventId })],
  ['drawMatchUps', () => ({ drawId })],
];

const stageFilters = [
  { stages: [MAIN] },
  { stages: [QUALIFYING] },
  { stages: [CONSOLATION] },
  { stages: [MAIN, QUALIFYING] },
  { stageSequences: [1] },
  { stageSequences: ['2'] },
  { stages: [MAIN], stageSequences: [1] },
];

const matches = (filter: any, matchUpId: string) => {
  const { stage, stageSequence } = expected[matchUpId];
  return (
    (!filter.stages || filter.stages.includes(stage)) &&
    (!filter.stageSequences || filter.stageSequences.map(Number).includes(stageSequence))
  );
};

describe.each(getters)('%s', (method, scope) => {
  const read = (params: Record<string, unknown>) => (tournamentEngine as any)[method]({ ...scope(), ...params });

  it.each([true, false])('matchUpFilters select by the structure stage, inContext %s', (inContext) => {
    const all = idsOf(read({ inContext }));
    expect(all.length).toBeGreaterThan(0);
    let selectedSome = false;
    for (const matchUpFilters of stageFilters) {
      const selected = idsOf(read({ inContext, matchUpFilters }));
      expect(selected).toEqual(all.filter((matchUpId) => matches(matchUpFilters, matchUpId)));
      if (selected.length) selectedSome = true;
    }
    expect(selectedSome).toEqual(true);
  });

  it.each([true, false])('contextFilters select the same matchUps, inContext %s', (inContext) => {
    const all = idsOf(read({ inContext }));
    for (const contextFilters of stageFilters) {
      expect(idsOf(read({ inContext, contextFilters }))).toEqual(
        all.filter((matchUpId) => matches(contextFilters, matchUpId)),
      );
    }
  });
});

it('the line matchUps of a TEAM draw are selected with their dual', () => {
  const lines = tournamentEngine
    .allTournamentMatchUps({ inContext: false, matchUpFilters: { stages: [MAIN], isCollectionMatchUp: true } })
    .matchUps.map(({ matchUpId }: any) => matchUpId);
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every((matchUpId: string) => expected[matchUpId].stage === MAIN)).toEqual(true);
  expect(
    tournamentEngine.allTournamentMatchUps({
      matchUpFilters: { stages: [QUALIFYING], isCollectionMatchUp: true },
      inContext: false,
    }).matchUps,
  ).toEqual([]);
});
