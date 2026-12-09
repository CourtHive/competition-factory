import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INSUFFICIENT_UUIDS, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import {
  AD_HOC,
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  LUCKY_DRAW,
  MAIN,
  OLYMPIC,
  PAGE_PLAYOFF,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

const { COLLEGE_DEFAULT } = tieFormatConstants;

/**
 * Draw generation draws structure ids, matchUp ids and collection ids from separate caller-supplied pools
 * (`structureUuids`, `matchUpUuids`, `tieFormatUuids`), so a mutation replayed on client and server mints the same ids.
 * A supplied pool is not a hint: one too short for the draw is refused with INSUFFICIENT_UUIDS before anything is
 * written, and no supplied pool mints as before. The one `uuids` pool that fed all three is refused.
 */

function drawIdsOf(drawDefinition: any) {
  const structures = drawDefinition.structures.flatMap((structure: any) => [
    structure,
    ...(structure.structures ?? []),
  ]);
  const matchUps = structures
    .flatMap((structure: any) => structure.matchUps ?? [])
    .flatMap((matchUp: any) => [matchUp, ...(matchUp.tieMatchUps ?? [])]);
  return {
    structureIds: structures.map(({ structureId }) => structureId),
    matchUpIds: matchUps.map(({ matchUpId }) => matchUpId),
  };
}

const pool = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`);

function setUpEvent(eventType?: string) {
  tournamentEngine.reset();
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [
      eventType === TEAM_EVENT
        ? {
            eventType: TEAM_EVENT,
            tieFormat: resolveTieFormat(COLLEGE_DEFAULT),
            participantsProfile: { scaledParticipantsCount: 0 },
          }
        : { participantsProfile: { participantsCount: 16 } },
    ],
    participantsProfile: { participantsCount: 16 },
    setState: true,
  });
  return eventId;
}

const DRAWS: { name: string; args: any; eventType?: string }[] = [
  { name: SINGLE_ELIMINATION, args: { drawType: SINGLE_ELIMINATION, drawSize: 16 } },
  { name: ROUND_ROBIN, args: { drawType: ROUND_ROBIN, drawSize: 16 } },
  { name: FEED_IN, args: { drawType: FEED_IN, drawSize: 12 } },
  { name: COMPASS, args: { drawType: COMPASS, drawSize: 16 } },
  { name: CURTIS_CONSOLATION, args: { drawType: CURTIS_CONSOLATION, drawSize: 16 } },
  { name: FEED_IN_CHAMPIONSHIP, args: { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16 } },
  { name: FIRST_MATCH_LOSER_CONSOLATION, args: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16 } },
  { name: DOUBLE_ELIMINATION, args: { drawType: DOUBLE_ELIMINATION, drawSize: 8 } },
  { name: PAGE_PLAYOFF, args: { drawType: PAGE_PLAYOFF, drawSize: 4 } },
  {
    name: ROUND_ROBIN_WITH_PLAYOFF,
    args: {
      drawType: ROUND_ROBIN_WITH_PLAYOFF,
      drawSize: 16,
      structureOptions: { groupSize: 4, playoffGroups: [{ finishingPositions: [1], structureName: 'Gold' }] },
    },
  },
  {
    name: 'withPlayoffs',
    args: { drawType: SINGLE_ELIMINATION, drawSize: 16, withPlayoffs: { roundProfiles: [{ 1: 1 }, { 2: 1 }] } },
  },
  { name: 'voluntaryConsolation', args: { drawType: SINGLE_ELIMINATION, drawSize: 16, voluntaryConsolation: {} } },
  {
    name: 'qualifying',
    args: {
      drawType: SINGLE_ELIMINATION,
      drawSize: 16,
      qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 8, qualifyingPositions: 4 }] }],
    },
  },
  {
    name: 'feed-in qualifying',
    args: {
      drawType: SINGLE_ELIMINATION,
      drawSize: 16,
      qualifyingProfiles: [
        { roundTarget: 1, structureProfiles: [{ drawSize: 12, qualifyingPositions: 4, drawType: FEED_IN }] },
      ],
    },
  },
  {
    name: 'round robin qualifying',
    args: {
      drawType: SINGLE_ELIMINATION,
      drawSize: 16,
      qualifyingProfiles: [
        { roundTarget: 1, structureProfiles: [{ drawSize: 8, qualifyingPositions: 4, drawType: ROUND_ROBIN }] },
      ],
    },
  },
  { name: LUCKY_DRAW, args: { drawType: LUCKY_DRAW, drawSize: 12 } },
  { name: OLYMPIC, args: { drawType: OLYMPIC, drawSize: 16 } },
  { name: FIRST_ROUND_LOSER_CONSOLATION, args: { drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 16 } },
  { name: AD_HOC, args: { drawType: AD_HOC, drawSize: 16, automated: true, roundsCount: 2 } },
  { name: 'TEAM', args: { drawType: SINGLE_ELIMINATION, drawSize: 4 }, eventType: TEAM_EVENT },
];

describe('generateDrawDefinition: separate, sized id pools', () => {
  it.each(DRAWS)('$name: exact pools are used, short pools are refused, no pool mints', ({ args, eventType }) => {
    const eventId = setUpEvent(eventType);

    // no pool: ids are minted, as before
    let result: any = tournamentEngine.generateDrawDefinition({ eventId, ...args });
    expect(result.success).toEqual(true);
    const minted = drawIdsOf(result.drawDefinition);
    const structureUuids = pool('s', minted.structureIds.length);
    const matchUpUuids = pool('m', minted.matchUpIds.length);
    expect(minted.structureIds.some((id) => structureUuids.includes(id))).toEqual(false);

    // exact pools: every id of each kind comes from its pool; the caller's arrays are not consumed
    const structurePool = [...structureUuids];
    const matchUpPool = [...matchUpUuids];
    result = tournamentEngine.generateDrawDefinition({
      eventId,
      ...args,
      structureUuids: structurePool,
      matchUpUuids: matchUpPool,
    });
    expect(result.success).toEqual(true);
    const pooled = drawIdsOf(result.drawDefinition);
    expect([...pooled.structureIds].sort()).toEqual([...structureUuids].sort());
    expect([...pooled.matchUpIds].sort()).toEqual([...matchUpUuids].sort());
    expect(structurePool).toEqual(structureUuids);
    expect(matchUpPool).toEqual(matchUpUuids);

    // the same pools reproduce the same draw ids
    const replay: any = tournamentEngine.generateDrawDefinition({ eventId, ...args, structureUuids, matchUpUuids });
    expect(drawIdsOf(replay.drawDefinition)).toEqual(pooled);

    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);

    // each pool one short: refused, naming the pool and the shortfall
    result = tournamentEngine.generateDrawDefinition({
      eventId,
      ...args,
      structureUuids: structureUuids.slice(1),
      matchUpUuids,
    });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(result.context.structureUuids).toEqual({
      supplied: structureUuids.length - 1,
      required: structureUuids.length,
      shortfall: 1,
    });
    expect(result.drawDefinition).toBeUndefined();

    result = tournamentEngine.generateDrawDefinition({
      eventId,
      ...args,
      structureUuids,
      matchUpUuids: matchUpUuids.slice(1),
    });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(result.context.matchUpUuids).toEqual({
      supplied: matchUpUuids.length - 1,
      required: matchUpUuids.length,
      shortfall: 1,
    });

    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
  });

  it('takes ids from the end of each pool, in generation order', () => {
    const eventId = setUpEvent();
    const structureUuids = ['s-last', 's-first'];
    const matchUpUuids = pool('m', 15);
    const result: any = tournamentEngine.generateDrawDefinition({
      drawType: SINGLE_ELIMINATION,
      drawSize: 16,
      structureUuids: structureUuids.slice(1),
      matchUpUuids,
      eventId,
    });
    expect(result.success).toEqual(true);
    const main = result.drawDefinition.structures.find(({ stage }) => stage === MAIN);
    expect(main.structureId).toEqual('s-first');
    // round 1, position 1 is the first matchUp generated
    const first = main.matchUps.find(({ roundNumber, roundPosition }) => roundNumber === 1 && roundPosition === 1);
    expect(first.matchUpId).toEqual('m-15');
  });

  it("a TEAM draw's collection ids come from tieFormatUuids, and a short tieFormatUuids is refused", () => {
    tournamentEngine.reset();
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventType: TEAM_EVENT, participantsProfile: { participantsCount: 4 } }],
      setState: true,
    });
    const tieFormat: any = resolveTieFormat(COLLEGE_DEFAULT);
    tieFormat.collectionDefinitions.forEach((collectionDefinition: any) => delete collectionDefinition.collectionId);
    const collectionsCount = tieFormat.collectionDefinitions.length;
    const tieFormatUuids = pool('c', collectionsCount);

    let result: any = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 4, tieFormat, tieFormatUuids });
    expect(result.success).toEqual(true);
    const collectionIds = result.drawDefinition.tieFormat.collectionDefinitions.map(({ collectionId }) => collectionId);
    expect([...collectionIds].sort()).toEqual([...tieFormatUuids].sort());

    result = tournamentEngine.generateDrawDefinition({
      tieFormatUuids: tieFormatUuids.slice(1),
      drawSize: 4,
      tieFormat,
      eventId,
    });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
  });

  it('refuses the single uuids pool, and pools that are not arrays of distinct strings', () => {
    const eventId = setUpEvent();
    let result: any = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 16, uuids: pool('u', 40) });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('structureUuids');

    result = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 16, structureUuids: 'abc' });
    expect(result.error).toEqual(INVALID_VALUES);
    result = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 16, matchUpUuids: ['a', 'a'] });
    expect(result.error).toEqual(INVALID_VALUES);
    result = tournamentEngine.generateDrawDefinition({
      structureUuids: ['a'],
      matchUpUuids: ['a'],
      drawSize: 16,
      eventId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });
});

describe('addPlayoffStructures: separate, sized id pools', () => {
  function setUpDraw() {
    tournamentEngine.reset();
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 16 }], setState: true });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    return { drawId, structureId: drawDefinition.structures[0].structureId };
  }

  it('uses exact pools; refuses a short pool with nothing written', () => {
    const { drawId, structureId } = setUpDraw();
    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);

    // 3-4 playoff: one structure, one matchUp
    let result: any = tournamentEngine.addPlayoffStructures({
      playoffPositions: [3, 4],
      structureUuids: ['p-1'],
      matchUpUuids: [],
      structureId,
      drawId,
    });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(result.context.matchUpUuids).toEqual({ supplied: 0, required: 1, shortfall: 1 });
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);

    result = tournamentEngine.addPlayoffStructures({
      playoffPositions: [3, 4],
      structureId,
      uuids: ['u-1', 'u-2'],
      drawId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);

    result = tournamentEngine.addPlayoffStructures({
      playoffPositions: [3, 4],
      structureUuids: ['p-1'],
      matchUpUuids: ['pm-1'],
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const playoff = drawDefinition.structures.find((structure: any) => structure.structureId === 'p-1');
    expect(playoff.matchUps.map(({ matchUpId }) => matchUpId)).toEqual(['pm-1']);
  });
});

describe('addQualifyingStructure: separate, sized id pools', () => {
  it('uses exact pools; refuses a short pool with nothing written', () => {
    tournamentEngine.reset();
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 32 }], setState: true });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const targetStructureId = drawDefinition.structures.find(({ stage }) => stage === MAIN).structureId;
    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);

    // two qualifying rounds of a 32 draw: 16 + 8 matchUps; the 7 of the later rounds are built, then given back
    const args = { qualifyingRoundNumber: 2, drawSize: 32, targetStructureId, drawId };
    let result: any = tournamentEngine.addQualifyingStructure({
      ...args,
      structureUuids: ['q-1'],
      matchUpUuids: pool('qm', 23),
    });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(result.context.matchUpUuids).toEqual({ supplied: 23, required: 24, shortfall: 1 });
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);

    result = tournamentEngine.addQualifyingStructure({ ...args, uuids: pool('u', 30) });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);

    result = tournamentEngine.addQualifyingStructure({
      ...args,
      structureUuids: ['q-1'],
      matchUpUuids: pool('qm', 24),
    });
    expect(result.success).toEqual(true);
    const qualifying = tournamentEngine
      .getEvent({ drawId })
      .drawDefinition.structures.find((structure: any) => structure.structureId === 'q-1');
    expect(qualifying.matchUps.map(({ matchUpId }) => matchUpId).sort()).toEqual(pool('qm', 24).sort());
  });
});

describe('mocksEngine passes a draw full pools or none', () => {
  it("a drawProfile's participant uuids are not drawn into its draw", () => {
    tournamentEngine.reset();
    // more than the 4 participants take: the rest once reached the draw's structure and matchUp ids
    const uuids = pool('p', 12);
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, drawType: FEED_IN_CHAMPIONSHIP, uniqueParticipants: true, uuids }],
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const { structureIds, matchUpIds } = drawIdsOf(drawDefinition);
    expect([...structureIds, ...matchUpIds].some((id) => uuids.includes(id))).toEqual(false);
  });

  it("a drawProfile's draw pools supply the ids the draw mints", () => {
    tournamentEngine.reset();
    const structureUuids = pool('s', 2);
    const matchUpUuids = pool('m', 4);
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, drawType: FEED_IN_CHAMPIONSHIP, structureUuids, matchUpUuids }],
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const { structureIds, matchUpIds } = drawIdsOf(drawDefinition);
    expect([...structureIds].sort()).toEqual(structureUuids);
    expect([...matchUpIds].sort()).toEqual(matchUpUuids);
  });
});
