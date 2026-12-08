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
  qualifyingStructures,
  seatsOf,
  winnersOf,
} from './parallelQualifyingHarness';

// constants
import { QUALIFYING, QUALIFYING_GROUP_OPERATOR } from '@Constants/drawDefinitionConstants';
import {
  INSUFFICIENT_DRAW_POSITIONS,
  INVALID_PARTICIPANT_IDS,
  PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE,
} from '@Constants/errorConditionConstants';

// a chain of two stages: 8 play down to 4, who join 4 entered at the second stage; 2 of those 8 reach MAIN
const chain = () => ({
  roundTarget: 1,
  structureProfiles: [
    { stageSequence: 1, drawSize: 8, qualifyingPositions: 4 },
    { stageSequence: 2, drawSize: 8, qualifyingPositions: 2 },
  ],
});

/** 28 MAIN entries, 16 entries of the first qualifying stage and 8 of the second. */
function setupChains() {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 52 }, setState: true });
  const participantIds: string[] = tournamentEngine.getParticipants().participants.map(getParticipantId);
  const eventId: string = tournamentEngine.addEvent({ event: { eventName: 'Chains' } }).event.eventId;
  const mainIds = participantIds.slice(0, 28);
  const firstStageIds = participantIds.slice(28, 44);
  const secondStageIds = participantIds.slice(44);
  tournamentEngine.addEventEntries({ eventId, participantIds: mainIds });
  for (const [ids, entryStageSequence] of [
    [firstStageIds, 1],
    [secondStageIds, 2],
  ] as [string[], number][]) {
    const result: any = tournamentEngine.addEventEntries({
      entryStage: QUALIFYING,
      participantIds: ids,
      entryStageSequence,
      eventId,
    });
    expect(result.success).toEqual(true);
  }
  return { eventId, firstStageIds, secondStageIds };
}

/** Each chain's first and second stage structureIds: a first stage is the source of the link into its second. */
function chainsOf(drawId: string) {
  const { links } = drawOf(drawId);
  const secondStages = qualifyingStructures(drawId).filter((structure: any) => structure.stageSequence === 2);
  return secondStages.map((structure: any) => ({
    first: links.find((link: any) => link.target.structureId === structure.structureId).source.structureId as string,
    second: structure.structureId as string,
  }));
}

describe('two parallel qualifying chains of two stages into one MAIN round', () => {
  it('split the pool of each stage, send each first stage into its own second stage, and all reach MAIN', () => {
    const { eventId, firstStageIds, secondStageIds } = setupChains();
    const { drawId } = addParallelDraw(eventId, { qualifyingProfiles: [chain(), chain()] });
    const main: string = mainStructure(drawId).structureId;
    const structures = qualifyingStructures(drawId);
    expect(structures.map((structure: any) => structure.stageSequence).sort()).toEqual([1, 1, 2, 2]);
    expect(new Set(structures.map((structure: any) => structure.structureName)).size).toEqual(4);
    const chains = chainsOf(drawId);
    expect(chains.length).toEqual(2);
    expect(new Set(chains.flatMap(({ first, second }) => [first, second])).size).toEqual(4);

    // each stage's pool is split between the chains: nobody twice, nobody missed
    const [firstA, firstB] = chains.map(({ first }) => positionedIn(drawId, first));
    expect([firstA.length, firstB.length]).toEqual([8, 8]);
    expect([...firstA, ...firstB].sort()).toEqual(firstStageIds.toSorted());
    const [secondA, secondB] = chains.map(({ second }) => positionedIn(drawId, second));
    expect([secondA.length, secondB.length]).toEqual([4, 4]);
    expect([...secondA, ...secondB].sort()).toEqual(secondStageIds.toSorted());
    // each second stage holds 4 positions for its own first stage's qualifiers
    for (const { second } of chains)
      expect(seatsOf(drawId, second).filter((seat: any) => seat.qualifier && !seat.participantId).length).toEqual(4);

    // a participant of one chain's stage is refused in the other chain's
    let result: any = tournamentEngine.assignDrawPosition({
      structureId: chains[1].second,
      participantId: secondA[0],
      drawPosition: 1,
      drawId,
    });
    expect(result.error).toEqual(PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE);

    // the winners of each first stage go to its own second stage
    const finalists: string[] = [];
    for (const { first, second } of chains) {
      completeStructure(drawId, first);
      const winners = winnersOf(drawId, first, 1);
      expect(winners.length).toEqual(4);
      result = tournamentEngine.qualifierProgression({ drawId, eventId, structureId: second, targetRoundNumber: 1 });
      expect(result.success).toEqual(true);
      expect(result.assignedParticipants.map((assigned: any) => assigned.participantId).sort()).toEqual(
        winners.toSorted(),
      );
      const other = chains.find((candidate) => candidate.second !== second)!.second;
      expect(winners.filter((id) => positionedIn(drawId, other).includes(id))).toEqual([]);
    }
    for (const { first, second } of chains) {
      const inSecond = positionedIn(drawId, second);
      expect(inSecond.length).toEqual(8);
      expect(winnersOf(drawId, first, 1).every((id) => inSecond.includes(id))).toEqual(true);
      completeStructure(drawId, second);
      const winners = winnersOf(drawId, second, 2);
      expect(winners.length).toEqual(2);
      finalists.push(...winners);
    }

    // every final qualifier reaches MAIN, once
    expect(new Set(finalists).size).toEqual(4);
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.map((assigned: any) => assigned.participantId).sort()).toEqual(
      finalists.toSorted(),
    );
    const inMain = positionedIn(drawId, main);
    expect(inMain.length).toEqual(32);
    expect(new Set(inMain).size).toEqual(32);
  });

  it('OPERATOR leaves every stage of every chain unpositioned; each is positioned with a chosen set', () => {
    const { eventId, firstStageIds, secondStageIds } = setupChains();
    const { drawId } = addParallelDraw(eventId, {
      qualifyingGroupMethod: QUALIFYING_GROUP_OPERATOR,
      qualifyingProfiles: [chain(), chain()],
    });
    const chains = chainsOf(drawId);
    for (const { first, second } of chains) {
      expect(positionedIn(drawId, first)).toEqual([]);
      expect(positionedIn(drawId, second)).toEqual([]);
    }
    const position = (structureId: string, participantIds: string[]) =>
      tournamentEngine.automatedPositioning({ drawId, structureId, participantIds });

    // a second stage takes only its 4 entry places: the other 4 positions are its first stage's qualifiers'
    let result: any = position(chains[0].second, secondStageIds.slice(0, 5));
    expect(result.error).toEqual(INSUFFICIENT_DRAW_POSITIONS);
    // a first stage entry is not a second stage candidate
    result = position(chains[0].second, [firstStageIds[0]]);
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);

    chains.forEach(({ first, second }, index) => {
      const firstSet = firstStageIds.slice(index * 8, index * 8 + 8);
      const secondSet = secondStageIds.slice(index * 4, index * 4 + 4);
      result = position(first, firstSet);
      expect(result.success).toEqual(true);
      expect(positionedIn(drawId, first).toSorted()).toEqual(firstSet.toSorted());
      result = position(second, secondSet);
      expect(result.success).toEqual(true);
      expect(positionedIn(drawId, second).toSorted()).toEqual(secondSet.toSorted());
      expect(seatsOf(drawId, second).filter((seat: any) => seat.qualifier && !seat.participantId).length).toEqual(4);
    });
  });
});
