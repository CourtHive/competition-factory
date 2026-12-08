import { structureRoundTarget } from '@Helpers/entries/qualifyingSiblings';
import { getParticipantId } from '@Functions/global/extractors';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  addParallelDraw,
  completeStructure,
  drawOf,
  mainStructure,
  positionedIn,
  profile,
  qualifyingStructures,
  seatsOf,
  structureOf,
  winnersOf,
} from './parallelQualifyingHarness';

// constants and fixtures
import POLICY_POSITION_ACTIONS_UNRESTRICTED from '@Fixtures/policies/POLICY_POSITION_ACTIONS_UNRESTRICTED';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';

// a chain of two stages: 8 play down to 4, who join 4 entered at the second stage; 2 of those 8 reach MAIN
const chain = () => ({
  roundTarget: 1,
  structureProfiles: [
    { stageSequence: 1, drawSize: 8, qualifyingPositions: 4 },
    { stageSequence: 2, drawSize: 8, qualifyingPositions: 2 },
  ],
});
// one stage: 8 play down to 4, who reach MAIN
const oneStage = () => profile(8, 4);

type Layout = { chains: number; oneStages: number };

/** A draw of `chains` two-stage chains and `oneStages` one-stage structures into MAIN round 1, every pool full. */
function setup({ chains, oneStages }: Layout) {
  const qualifiersCount = chains * 2 + oneStages * 4;
  const counts = { main: 32 - qualifiersCount, first: (chains + oneStages) * 8, second: chains * 4 };
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: counts.main + counts.first + counts.second },
    setState: true,
  });
  const participantIds: string[] = tournamentEngine.getParticipants().participants.map(getParticipantId);
  const eventId: string = tournamentEngine.addEvent({ event: { eventName: 'Asymmetric' } }).event.eventId;
  const firstStageIds = participantIds.slice(counts.main, counts.main + counts.first);
  const secondStageIds = participantIds.slice(counts.main + counts.first);
  tournamentEngine.addEventEntries({ eventId, participantIds: participantIds.slice(0, counts.main) });
  for (const [ids, entryStageSequence] of [
    [firstStageIds, 1],
    [secondStageIds, 2],
  ] as [string[], number][]) {
    if (!ids.length) continue;
    const result: any = tournamentEngine.addEventEntries({
      entryStage: QUALIFYING,
      participantIds: ids,
      entryStageSequence,
      eventId,
    });
    expect(result.success).toEqual(true);
  }
  const qualifyingProfiles = [...Array.from({ length: chains }, chain), ...Array.from({ length: oneStages }, oneStage)];
  const { drawId } = addParallelDraw(eventId, { qualifyingProfiles });
  const main: string = mainStructure(drawId).structureId;
  const { links } = drawOf(drawId);
  const feeding = (structureId: string): string[] =>
    links.filter((link: any) => link.target.structureId === structureId).map((link: any) => link.source.structureId);
  // the structures feeding MAIN: a chain's second stage is itself fed; a one-stage structure is not
  const finals = feeding(main);
  const chainIds = finals
    .filter((structureId) => feeding(structureId).length)
    .map((second) => ({ first: feeding(second)[0], second }));
  const oneStageIds = finals.filter((structureId) => !feeding(structureId).length);
  expect([chainIds.length, oneStageIds.length]).toEqual([chains, oneStages]);
  return { eventId, drawId, main, chainIds, oneStageIds, firstStageIds, secondStageIds };
}

/** Each qualifying structure's stageSequence, the MAIN round it feeds and the structure its link enters. */
const labels = (drawId: string) =>
  Object.fromEntries(
    qualifyingStructures(drawId).map((structure: any) => [
      structure.structureId,
      {
        target: drawOf(drawId).links.find((link: any) => link.source.structureId === structure.structureId)?.target
          .structureId,
        roundTarget: structureRoundTarget(structure),
        stageSequence: structure.stageSequence,
      },
    ]),
  );

const without = (record: Record<string, unknown>, removed: string[]) =>
  Object.fromEntries(Object.entries(record).filter(([structureId]) => !removed.includes(structureId)));

const members = (drawId: string) =>
  Object.fromEntries(
    qualifyingStructures(drawId).map((structure: any) => [
      structure.structureId,
      positionedIn(drawId, structure.structureId).toSorted(),
    ]),
  );

const availableInRoundOne = (drawId: string, structureId: string): number =>
  tournamentEngine
    .getAvailableQualifyingTargets({ drawId, structureId })
    .targets.find(({ roundNumber }: any) => roundNumber === 1).availableQualifiersCount;

const openQualifierPositions = (drawId: string, structureId: string): number =>
  seatsOf(drawId, structureId).filter((seat: any) => seat.qualifier && !seat.participantId).length;

/** Empties a position of a structure: the participant removed, and who is then offered for the position. */
function vacateAndOffer(drawId: string, structureId: string) {
  const { drawPosition, participantId } = seatsOf(drawId, structureId).find((seat: any) => seat.participantId);
  const vacatedId: string = participantId;
  const result: any = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition });
  expect(result.success).toEqual(true);
  // the default policy offers position actions in a stage's first sequence only: a second stage is asked without it
  const { validActions } = tournamentEngine.positionActions({
    policyDefinitions: POLICY_POSITION_ACTIONS_UNRESTRICTED,
    structureId,
    drawPosition,
    drawId,
  });
  const offeredIds: string[] = (
    validActions.find((action: any) => action.type === ASSIGN_PARTICIPANT)?.availableParticipantIds ?? []
  ).toSorted();
  return { vacatedId, offeredIds };
}

const remove = (drawId: string, structureId: string) => {
  const result: any = tournamentEngine.removeStructure({ drawId, structureId });
  expect(result.success).toEqual(true);
  return result.removedStructureIds.toSorted();
};

const qualifyingRoundOf = (drawId: string, structureId: string): number =>
  drawOf(drawId).links.find((link: any) => link.source.structureId === structureId).source.roundNumber;

/** Plays a structure out and places its qualifiers in the structure it feeds: the qualifiers placed. */
function playInto(drawId: string, eventId: string, structureId: string, targetStructureId: string): string[] {
  completeStructure(drawId, structureId);
  const winners = winnersOf(drawId, structureId, qualifyingRoundOf(drawId, structureId));
  const result: any = tournamentEngine.qualifierProgression({
    structureId: targetStructureId,
    targetRoundNumber: 1,
    eventId,
    drawId,
  });
  expect(result.success).toEqual(true);
  const placed: string[] = result.assignedParticipants.map((assigned: any) => assigned.participantId);
  expect(placed.toSorted()).toEqual(winners.toSorted());
  return placed;
}

describe('a two-stage qualifying chain beside a one-stage structure into the same MAIN round', () => {
  it('shares the first stage pool between the chain and the one-stage structure; every qualifier reaches MAIN', () => {
    const { eventId, drawId, main, chainIds, oneStageIds, firstStageIds, secondStageIds } = setup({
      chains: 1,
      oneStages: 1,
    });
    const [{ first, second }] = chainIds;
    const [single] = oneStageIds;
    expect(labels(drawId)).toEqual({
      [first]: { stageSequence: 1, roundTarget: 1, target: second },
      [second]: { stageSequence: 2, roundTarget: 1, target: main },
      [single]: { stageSequence: 1, roundTarget: 1, target: main },
    });

    // an entrant of the first stage starts in the chain or in the one-stage structure: one pool, split in two
    const [inFirst, inSingle, inSecond] = [first, single, second].map((id) => positionedIn(drawId, id));
    expect([inFirst.length, inSingle.length]).toEqual([8, 8]);
    expect([...inFirst, ...inSingle].sort()).toEqual(firstStageIds.toSorted());
    expect(inSecond.toSorted()).toEqual(secondStageIds.toSorted());
    expect(seatsOf(drawId, second).filter((seat: any) => seat.qualifier && !seat.participantId).length).toEqual(4);
    expect(seatsOf(drawId, main).filter((seat: any) => seat.qualifier).length).toEqual(6);

    playInto(drawId, eventId, first, second);
    expect(positionedIn(drawId, second).length).toEqual(8);
    completeStructure(drawId, second);
    completeStructure(drawId, single);
    const qualifiers = [...winnersOf(drawId, second, 2), ...winnersOf(drawId, single, 1)];
    expect(new Set(qualifiers).size).toEqual(6);
    const result: any = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    const inMain = positionedIn(drawId, main);
    expect(qualifiers.every((id) => inMain.includes(id))).toEqual(true);
    expect(new Set(inMain).size).toEqual(32);
  });

  it("removing the chain's second stage removes the chain: the one-stage structure is as it was", () => {
    const { eventId, drawId, main, chainIds, oneStageIds } = setup({ chains: 1, oneStages: 1 });
    const [{ first, second }] = chainIds;
    const [single] = oneStageIds;
    const [labelsBefore, membersBefore] = [labels(drawId), members(drawId)];

    expect(remove(drawId, second)).toEqual([first, second].sort());
    expect(labels(drawId)).toEqual(without(labelsBefore, [first, second]));
    expect(members(drawId)).toEqual(without(membersBefore, [first, second]));
    expect(availableInRoundOne(drawId, main)).toEqual(2);

    // the removed first stage's participants are first stage entries again: candidates of the one-stage structure
    const { vacatedId, offeredIds } = vacateAndOffer(drawId, single);
    expect(offeredIds).toEqual([...membersBefore[first], vacatedId].sort());
    const result: any = tournamentEngine.assignDrawPosition({
      drawPosition: seatsOf(drawId, single).find((seat: any) => !seat.participantId).drawPosition,
      participantId: vacatedId,
      structureId: single,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(playInto(drawId, eventId, single, main).length).toEqual(4);
  });

  it("removing the chain's first stage leaves its second stage and the one-stage structure in their pools", () => {
    const { eventId, drawId, main, chainIds, oneStageIds } = setup({ chains: 1, oneStages: 1 });
    const [{ first, second }] = chainIds;
    const [single] = oneStageIds;
    const [labelsBefore, membersBefore] = [labels(drawId), members(drawId)];

    expect(remove(drawId, first)).toEqual([first]);
    // the second stage is still the second stage: its members are its own, not the one-stage structure's candidates
    expect(labels(drawId)).toEqual(without(labelsBefore, [first]));
    expect(members(drawId)).toEqual(without(membersBefore, [first]));
    expect(availableInRoundOne(drawId, main)).toEqual(0);
    expect(openQualifierPositions(drawId, second)).toEqual(4);

    // the removed first stage's participants are candidates of the one-stage structure, nobody else is
    const { vacatedId, offeredIds } = vacateAndOffer(drawId, single);
    expect(offeredIds).toEqual([...membersBefore[first], vacatedId].sort());
    let result: any = tournamentEngine.assignDrawPosition({
      drawPosition: seatsOf(drawId, single).find((seat: any) => !seat.participantId).drawPosition,
      participantId: vacatedId,
      structureId: single,
      drawId,
    });
    expect(result.success).toEqual(true);

    // a new first stage is attached to the second stage and takes the removed one's participants
    result = tournamentEngine.addQualifyingStructure({
      targetStructureId: second,
      qualifyingPositions: 4,
      drawSize: 8,
      drawId,
    });
    expect(result.success).toEqual(true);
    const added: string = qualifyingStructures(drawId).find(
      (structure: any) => ![second, single].includes(structure.structureId),
    ).structureId;
    expect(labels(drawId)).toEqual({
      ...without(labelsBefore, [first]),
      [added]: { stageSequence: 1, roundTarget: 1, target: second },
    });
    result = tournamentEngine.automatedPositioning({
      participantIds: membersBefore[first],
      structureId: added,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(members(drawId)).toEqual({ ...without(membersBefore, [first]), [added]: membersBefore[first] });

    playInto(drawId, eventId, added, second);
    completeStructure(drawId, second);
    completeStructure(drawId, single);
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.length).toEqual(6);
    expect(new Set(positionedIn(drawId, main)).size).toEqual(32);
  });

  it('removing the one-stage structure leaves the chain as it was and returns its participants to the pool', () => {
    const { eventId, drawId, main, chainIds, oneStageIds } = setup({ chains: 1, oneStages: 1 });
    const [{ first, second }] = chainIds;
    const [single] = oneStageIds;
    const [labelsBefore, membersBefore] = [labels(drawId), members(drawId)];

    expect(remove(drawId, single)).toEqual([single]);
    expect(labels(drawId)).toEqual(without(labelsBefore, [single]));
    expect(members(drawId)).toEqual(without(membersBefore, [single]));
    expect(availableInRoundOne(drawId, main)).toEqual(4);

    const { vacatedId, offeredIds } = vacateAndOffer(drawId, first);
    expect(offeredIds).toEqual([...membersBefore[single], vacatedId].sort());
    // the second stage is offered nobody of the first stage pool
    const ofSecond = vacateAndOffer(drawId, second);
    expect(ofSecond.offeredIds).toEqual([ofSecond.vacatedId]);

    // another one-stage structure takes the positions given back, and the removed one's participants
    let result: any = tournamentEngine.addQualifyingStructure({
      targetStructureId: main,
      qualifyingPositions: 4,
      roundTarget: 1,
      drawSize: 8,
      drawId,
    });
    expect(result.success).toEqual(true);
    const added: string = qualifyingStructures(drawId).find(
      (structure: any) => ![first, second].includes(structure.structureId),
    ).structureId;
    expect(labels(drawId)).toEqual({
      ...without(labelsBefore, [single]),
      [added]: { stageSequence: 1, roundTarget: 1, target: main },
    });
    result = tournamentEngine.automatedPositioning({
      participantIds: membersBefore[single],
      structureId: added,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(playInto(drawId, eventId, added, main).length).toEqual(4);
  });

  it('removing one of two one-stage structures beside a chain leaves the other in the first stage pool', () => {
    const { eventId, drawId, main, chainIds, oneStageIds } = setup({ chains: 1, oneStages: 2 });
    const [{ first }] = chainIds;
    const [kept, removed] = oneStageIds;
    const [labelsBefore, membersBefore] = [labels(drawId), members(drawId)];
    expect(structureOf(drawId, kept).stageSequence).toEqual(1);

    expect(remove(drawId, removed)).toEqual([removed]);
    expect(labels(drawId)).toEqual(without(labelsBefore, [removed]));
    expect(members(drawId)).toEqual(without(membersBefore, [removed]));

    // the pool the kept structure shares is still the first stage's: the removed structure's participants, and
    // nobody positioned in the chain
    const { vacatedId, offeredIds } = vacateAndOffer(drawId, kept);
    expect(offeredIds).toEqual([...membersBefore[removed], vacatedId].sort());
    expect(vacateAndOffer(drawId, first).offeredIds).toContain(vacatedId);
    expect(availableInRoundOne(drawId, main)).toEqual(4);
    expect(playInto(drawId, eventId, kept, main).length).toBeGreaterThan(0);
  });
});

describe('two symmetric two-stage qualifying chains', () => {
  it("removing one chain's first stage leaves its second stage, and the other chain, in their pools", () => {
    const { drawId, main, chainIds } = setup({ chains: 2, oneStages: 0 });
    const [a, b] = chainIds;
    const [labelsBefore, membersBefore] = [labels(drawId), members(drawId)];

    expect(remove(drawId, a.first)).toEqual([a.first]);
    expect(labels(drawId)).toEqual(without(labelsBefore, [a.first]));
    expect(members(drawId)).toEqual(without(membersBefore, [a.first]));
    expect(availableInRoundOne(drawId, main)).toEqual(0);
    expect(openQualifierPositions(drawId, a.second)).toEqual(4);

    // the removed structure's participants are candidates of the other first stage only
    let { vacatedId, offeredIds } = vacateAndOffer(drawId, b.first);
    expect(offeredIds).toEqual([...membersBefore[a.first], vacatedId].sort());
    // a second stage is offered its own stage's unplaced entries: nobody of the first stage, nobody placed elsewhere
    ({ vacatedId, offeredIds } = vacateAndOffer(drawId, b.second));
    expect(offeredIds).toEqual([vacatedId]);
    const ofB = vacatedId;
    ({ vacatedId, offeredIds } = vacateAndOffer(drawId, a.second));
    expect(offeredIds).toEqual([ofB, vacatedId].sort());
  });

  it('removing one chain leaves the other as it was', () => {
    const { eventId, drawId, main, chainIds } = setup({ chains: 2, oneStages: 0 });
    const [a, b] = chainIds;
    const [labelsBefore, membersBefore] = [labels(drawId), members(drawId)];

    expect(remove(drawId, a.second)).toEqual([a.first, a.second].sort());
    expect(labels(drawId)).toEqual(without(labelsBefore, [a.first, a.second]));
    expect(members(drawId)).toEqual(without(membersBefore, [a.first, a.second]));
    expect(availableInRoundOne(drawId, main)).toEqual(2);

    playInto(drawId, eventId, b.first, b.second);
    expect(playInto(drawId, eventId, b.second, main).length).toEqual(2);
  });
});

describe('a structure attached in front of a qualifying structure', () => {
  it('makes the structure it feeds sequence 2, which it stays when the attached structure is removed', () => {
    const { drawId, main, oneStageIds } = setup({ chains: 0, oneStages: 1 });
    const [qualifying] = oneStageIds;
    const membersBefore = members(drawId);
    let result: any = tournamentEngine.addQualifyingStructure({
      targetStructureId: qualifying,
      qualifyingPositions: 2,
      drawSize: 8,
      drawId,
    });
    expect(result.success).toEqual(true);
    const added: string = qualifyingStructures(drawId).find(
      (structure: any) => structure.structureId !== qualifying,
    ).structureId;
    const attached = {
      [qualifying]: { stageSequence: 2, roundTarget: 1, target: main },
      [added]: { stageSequence: 1, roundTarget: 1, target: qualifying },
    };
    expect(labels(drawId)).toEqual(attached);

    result = tournamentEngine.removeStructure({ drawId, structureId: added });
    expect(result.success).toEqual(true);
    expect(labels(drawId)).toEqual(without(attached, [added]));
    expect(members(drawId)).toEqual(membersBefore);
  });
});
