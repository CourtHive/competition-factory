import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getParticipantId } from '@Functions/global/extractors';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { SPLIT_SHUTTLE, SPLIT_WATERFALL } from '@Constants/flightConstants';
import { SINGLES } from '@Constants/eventConstants';
import { RATING } from '@Constants/scaleConstants';
import { ELO } from '@Constants/ratingConstants';
import {
  FEED_IN,
  MAIN,
  QUALIFYING,
  QUALIFYING_GROUP_OPERATOR,
  QUALIFYING_GROUP_RANDOM,
  QUALIFYING_GROUP_SEEDED,
} from '@Constants/drawDefinitionConstants';
import {
  INSUFFICIENT_DRAW_POSITIONS,
  INVALID_PARTICIPANT_IDS,
  INVALID_VALUES,
  MISSING_VALUE,
  NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS,
  PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE,
  QUALIFYING_CAPACITY_EXCEEDED,
} from '@Constants/errorConditionConstants';

const scaleAttributes = { eventType: SINGLES, scaleType: RATING, scaleName: ELO };

// a seeded random source: the same seed gives the same sequence
function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/** A tournament whose one event has `main` MAIN entries and `qualifying` QUALIFYING entries. */
function setup({ main = 24, qualifying = 24, scaled = false } = {}) {
  const participantsCount = main + qualifying;
  mocksEngine.generateTournamentRecord({
    participantsProfile: {
      participantsCount,
      ...(scaled && { scaledParticipantsCount: participantsCount, category: { ratingType: ELO } }),
    },
    setState: true,
  });
  const participantIds = tournamentEngine.getParticipants().participants.map(getParticipantId);
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'Groups' } });
  const eventId = event.eventId;
  const mainIds = participantIds.slice(0, main);
  const qualifyingIds = participantIds.slice(main);
  tournamentEngine.addEventEntries({ eventId, participantIds: mainIds });
  tournamentEngine.addEventEntries({ eventId, participantIds: qualifyingIds, entryStage: QUALIFYING });
  return { eventId, mainIds, qualifyingIds };
}

const profile = (drawSize: number, qualifyingPositions: number, extra: any = {}) => ({
  structureProfiles: [{ drawSize, qualifyingPositions }],
  ...extra,
});

// the participants positioned in a structure (a ROUND_ROBIN container holds its assignments in its groups)
const positioned = (structure) =>
  [structure, ...(structuresOf(structure) ?? [])]
    .flatMap((s) => positionAssignmentsOf(s) ?? [])
    .map(({ participantId }) => participantId)
    .filter(Boolean);

const qualifyingStructures = (drawDefinition) => drawDefinition.structures.filter(({ stage }) => stage === QUALIFYING);

const ratingOf = (participantId: string) =>
  tournamentEngine.getParticipantScaleItem({ scaleAttributes, participantId }).scaleItem?.scaleValue;

describe('qualifying profiles sharing a roundTarget are parallel qualifying structures', () => {
  it('splits the qualifying pool at random by default: each structure is positioned with its share only', () => {
    const { eventId, qualifyingIds } = setup();
    const generate = (seed: number) =>
      tournamentEngine.generateDrawDefinition({
        qualifyingProfiles: [profile(16, 4), profile(8, 4)],
        random: seededRandom(seed),
        drawSize: 32,
        eventId,
      });

    const result: any = generate(7);
    expect(result.success).toEqual(true);
    const [a, b] = qualifyingStructures(result.drawDefinition);
    expect(a.structureName).not.toEqual(b.structureName);
    const [aIds, bIds] = [positioned(a), positioned(b)];
    expect(aIds.length).toEqual(16);
    expect(bIds.length).toEqual(8);
    expect(aIds.filter((id) => bIds.includes(id))).toEqual([]);
    expect([...aIds, ...bIds].sort()).toEqual(qualifyingIds.toSorted());

    // the split is the random source's
    const again: any = generate(7);
    expect(positioned(qualifyingStructures(again.drawDefinition)[1]).sort()).toEqual(bIds.toSorted());

    // the event's entries are not written
    const entries = tournamentEngine.getEvent({ eventId }).event.entries;
    expect(entries.every((entry) => Object.keys(entry).every((key) => !/group/i.test(key)))).toEqual(true);
  });

  it('SEEDED splits by scaleAttributes with SPLIT_SHUTTLE unless another splitMethod is given', () => {
    const { eventId, qualifyingIds } = setup({ main: 28, qualifying: 16, scaled: true });
    const byRating = qualifyingIds.toSorted((x, y) => ratingOf(x) - ratingOf(y));
    const generate = (params = {}) =>
      tournamentEngine.generateDrawDefinition({
        qualifyingProfiles: [profile(8, 2), profile(8, 2)],
        drawSize: 32,
        scaleAttributes,
        eventId,
        ...params,
      });

    // given scaleAttributes, SEEDED is the default
    let result: any = generate();
    expect(result.success).toEqual(true);
    let [a, b] = qualifyingStructures(result.drawDefinition).map(positioned);
    // shuttle: 1 A, 2 B, 3 B, 4 A
    expect(b.length).toEqual(8);
    expect(byRating.slice(0, 4).map((id) => (a.includes(id) ? 'A' : 'B'))).toEqual(['A', 'B', 'B', 'A']);

    result = generate({ qualifyingGroupMethod: QUALIFYING_GROUP_SEEDED, splitMethod: SPLIT_WATERFALL });
    expect(result.success).toEqual(true);
    [a, b] = qualifyingStructures(result.drawDefinition).map(positioned);
    expect(byRating.slice(0, 4).map((id) => (a.includes(id) ? 'A' : 'B'))).toEqual(['A', 'B', 'A', 'B']);
    expect(byRating.slice(0, 4).filter((id) => b.includes(id)).length).toEqual(2);

    result = generate({ qualifyingGroupMethod: QUALIFYING_GROUP_SEEDED, splitMethod: SPLIT_SHUTTLE });
    [a, b] = qualifyingStructures(result.drawDefinition).map(positioned);
    expect(a.length).toEqual(8);
    expect(b.length).toEqual(8);
  });

  it('SEEDED with unequal structures fills each to its drawSize', () => {
    const { eventId } = setup({ main: 24, qualifying: 24, scaled: true });
    const result: any = tournamentEngine.generateDrawDefinition({
      qualifyingGroupMethod: QUALIFYING_GROUP_SEEDED,
      qualifyingProfiles: [profile(16, 4), profile(8, 4)],
      scaleAttributes,
      drawSize: 32,
      eventId,
    });
    expect(result.success).toEqual(true);
    expect(qualifyingStructures(result.drawDefinition).map((s) => positioned(s).length)).toEqual([16, 8]);
  });

  it('RANDOM keeps the seeds apart when scaleAttributes and seeds are given', () => {
    const { eventId, qualifyingIds } = setup({ main: 28, qualifying: 16, scaled: true });
    const byRating = qualifyingIds.toSorted((x, y) => ratingOf(x) - ratingOf(y));
    const seeded = { structureProfiles: [{ drawSize: 8, qualifyingPositions: 2, seedsCount: 2 }] };
    for (const seed of [1, 2, 3]) {
      const result: any = tournamentEngine.generateDrawDefinition({
        qualifyingGroupMethod: QUALIFYING_GROUP_RANDOM,
        qualifyingProfiles: [seeded, seeded],
        random: seededRandom(seed),
        scaleAttributes,
        drawSize: 32,
        eventId,
      });
      expect(result.success).toEqual(true);
      const [a, b] = qualifyingStructures(result.drawDefinition).map(positioned);
      const top = byRating.slice(0, 4);
      expect(top.filter((id) => a.includes(id)).length).toEqual(2);
      expect(top.filter((id) => b.includes(id)).length).toEqual(2);
    }
  });

  it('OPERATOR generates the structures with nobody positioned; a participant is placed in one of them only', () => {
    const { eventId, qualifyingIds } = setup();
    let result: any = tournamentEngine.generateDrawDefinition({
      qualifyingGroupMethod: QUALIFYING_GROUP_OPERATOR,
      qualifyingProfiles: [profile(16, 4), profile(8, 4)],
      drawSize: 32,
      eventId,
    });
    expect(result.success).toEqual(true);
    const drawDefinition = result.drawDefinition;
    const [a, b] = qualifyingStructures(drawDefinition);
    expect(positioned(a)).toEqual([]);
    expect(positioned(b)).toEqual([]);
    expect(positioned(drawDefinition.structures.find(({ stage }) => stage === MAIN)).length).toEqual(24);

    result = tournamentEngine.addDrawDefinition({ drawDefinition, eventId });
    expect(result.success).toEqual(true);
    const { drawId } = drawDefinition;
    const [participantId] = qualifyingIds;
    result = tournamentEngine.assignDrawPosition({
      drawId,
      structureId: a.structureId,
      drawPosition: 1,
      participantId,
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.assignDrawPosition({
      drawId,
      structureId: b.structureId,
      drawPosition: 1,
      participantId,
    });
    expect(result.error).toEqual(PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE);

    // while more of the pool is unplaced than it has positions, the other structure cannot be positioned automatically
    result = tournamentEngine.automatedPositioning({ drawId, structureId: b.structureId });
    expect(result.error).toEqual(INSUFFICIENT_DRAW_POSITIONS);

    // the operator fills the first; the rest of the pool positions the other
    qualifyingIds.slice(1, 16).forEach((id, index) => {
      result = tournamentEngine.assignDrawPosition({
        structureId: a.structureId,
        drawPosition: index + 2,
        participantId: id,
        drawId,
      });
      expect(result.success).toEqual(true);
    });
    result = tournamentEngine.automatedPositioning({ drawId, structureId: b.structureId });
    expect(result.success).toEqual(true);
    const placedInB = positioned(
      tournamentEngine.getEvent({ drawId }).drawDefinition.structures.find((s) => s.structureId === b.structureId),
    );
    expect(placedInB.toSorted()).toEqual(qualifyingIds.slice(16).sort());
  });

  it("a profile's participantIds pre-assign its structure; the others share the rest", () => {
    const { eventId, qualifyingIds } = setup();
    const site = qualifyingIds.slice(4, 20);
    let result: any = tournamentEngine.generateDrawDefinition({
      qualifyingProfiles: [profile(16, 4, { participantIds: site }), profile(8, 4)],
      drawSize: 32,
      eventId,
    });
    expect(result.success).toEqual(true);
    let [a, b] = qualifyingStructures(result.drawDefinition).map(positioned);
    expect(a.toSorted()).toEqual(site.toSorted());
    expect(b.toSorted()).toEqual(qualifyingIds.filter((id) => !site.includes(id)).sort());

    // every profile naming its participants is the split
    const other = qualifyingIds.filter((id) => !site.includes(id));
    result = tournamentEngine.generateDrawDefinition({
      qualifyingProfiles: [profile(16, 4, { participantIds: site }), profile(8, 4, { participantIds: other })],
      drawSize: 32,
      eventId,
    });
    expect(result.success).toEqual(true);
    [a, b] = qualifyingStructures(result.drawDefinition).map(positioned);
    expect(a.toSorted()).toEqual(site.toSorted());
    expect(b.toSorted()).toEqual(other.toSorted());
  });

  it("refuses a profile's participantIds that are not the pool's, are named twice, or overfill the structure", () => {
    const { eventId, qualifyingIds, mainIds } = setup();
    const generate = (a: string[], b?: string[]) =>
      tournamentEngine.generateDrawDefinition({
        qualifyingProfiles: [
          profile(16, 4, { participantIds: a }),
          profile(8, 4, b ? { participantIds: b } : undefined),
        ],
        drawSize: 32,
        eventId,
      });

    let result: any = generate([mainIds[0], ...qualifyingIds.slice(0, 3)]);
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(result.context.participantIds).toEqual([mainIds[0]]);

    result = generate(qualifyingIds.slice(0, 10), qualifyingIds.slice(8, 16));
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(result.context.participantIds).toEqual(qualifyingIds.slice(8, 10));

    result = generate(qualifyingIds.slice(0, 4), qualifyingIds.slice(4, 14));
    expect(result.error).toEqual(INSUFFICIENT_DRAW_POSITIONS);

    // the profiles without participantIds cannot hold what is left
    result = generate(qualifyingIds.slice(0, 4));
    expect(result.error).toEqual(INSUFFICIENT_DRAW_POSITIONS);
  });

  it('refuses an unknown qualifyingGroupMethod, and SEEDED without scaleAttributes', () => {
    const { eventId } = setup();
    const generate = (params) =>
      tournamentEngine.generateDrawDefinition({
        qualifyingProfiles: [profile(16, 4), profile(8, 4)],
        drawSize: 32,
        eventId,
        ...params,
      });
    let result: any = generate({ qualifyingGroupMethod: 'ALPHABETICAL' });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.context).toEqual({ qualifyingGroupMethod: 'ALPHABETICAL' });
    result = generate({ qualifyingGroupMethod: QUALIFYING_GROUP_SEEDED });
    expect(result.error).toEqual(MISSING_VALUE);
  });

  it("refuses structures whose qualifiers together exceed the round's positions", () => {
    // a FEED_IN MAIN of 48: 16 positions fed into round 2
    const { eventId } = setup({ main: 32, qualifying: 48 });
    const roundTwo = (drawSize: number, qualifyingPositions: number) =>
      profile(drawSize, qualifyingPositions, { roundTarget: 2 });

    const overfilled = (params = {}) =>
      tournamentEngine.generateDrawDefinition({
        qualifyingProfiles: [roundTwo(16, 8), roundTwo(32, 16)],
        drawType: FEED_IN,
        drawSize: 48,
        eventId,
        ...params,
      });
    // positioning MAIN finds no room for the qualifiers
    let result: any = overfilled();
    expect(result.error).toEqual(NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS);

    // nor is a MAIN left unpositioned given more qualifiers than its round has positions
    result = overfilled({ automated: false });
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
    expect(result.context).toEqual(
      expect.objectContaining({ roundTarget: 2, qualifiersCount: 24, drawPositionsCount: 16 }),
    );

    result = tournamentEngine.generateDrawDefinition({
      qualifyingProfiles: [roundTwo(16, 8), roundTwo(16, 8)],
      drawType: FEED_IN,
      drawSize: 48,
      eventId,
    });
    expect(result.success).toEqual(true);
  });
});
