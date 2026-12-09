import { positionAssignmentsOf, matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { defined } from '@Tests/helpers/defined';
import { generateFMLC } from '@Tests/mutations/drawDefinitions/primitives/firstMatchLoserConsolation';
import { completeMatchUp } from '@Tests/mutations/drawDefinitions/primitives/verifyMatchUps';
import { TEMPLATE_SEEDING_ITF as SEEDING_ITF } from '@courthive/competition-catalogue';
import { getDrawStructures } from '@Acquire/findStructure';
import { chunkArray } from '@Tools/arrays';
import { expect, it } from 'vitest';

// constants and fixtures
import type { CompletionValue } from '@Tests/mutations/drawDefinitions/primitives/verifyMatchUps';
import { CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import SEEDING_USTA from '@Fixtures/policies/POLICY_SEEDING_DEFAULT';

it('can support ITF Consolation BYE placement', () => {
  const participantsCount = 17;
  const seedsCount = 8;
  const drawSize = 32;

  const { mainStructureId, drawDefinition } = generateFMLC({
    policyDefinitions: SEEDING_ITF,
    participantsCount,
    seedsCount,
    drawSize,
  });

  const {
    structures: [mainStructure],
  } = getDrawStructures({ drawDefinition, stage: MAIN, stageSequence: 1 });
  const roundPositionReadyToScore =
    Math.max(
      ...defined(
        chunkArray(positionAssignmentsOf(mainStructure), 2).find((pair) =>
          pair.every((assignment) => assignment.participantId),
        ),
      ).map((pair) => pair.drawPosition),
    ) / 2;

  const testingSideIndex = roundPositionReadyToScore < 8 ? 0 : 1;
  const secondRoundPositionsReadyToScore = testingSideIndex ? [1, 2] : [7, 8];
  const secondRoundDrawPositions = matchUpsOf(mainStructure)
    ?.filter(
      (matchUp) =>
        matchUp.roundPosition &&
        matchUp.roundNumber === 2 &&
        secondRoundPositionsReadyToScore.includes(matchUp.roundPosition),
    )
    .flatMap((matchUp) => matchUp.drawPositions);
  const participantIds = positionAssignmentsOf(mainStructure)
    ?.filter((assignment) => secondRoundDrawPositions?.includes(assignment.drawPosition))
    .map((assignment) => assignment.participantId);

  // these will be the losing participantIds if side 1 wins first selected matchUp and side 2 wins second selected matchUp
  const losingParticipantIds = participantIds?.slice(1, 3);

  const completionValues: CompletionValue[] = [
    [1, roundPositionReadyToScore, 2, true],
    [2, secondRoundPositionsReadyToScore[0], 1, true], // side 1 had 1st round BYE, wins matchUp
    [2, secondRoundPositionsReadyToScore[1], 2, true], // side 2 had 1st round BYE, wins matchUp
  ];

  completionValues.forEach((values) => {
    const [roundNumber, roundPosition, winningSide, success] = values;
    const result = completeMatchUp({
      structureId: mainStructureId,
      roundPosition,
      drawDefinition,
      roundNumber,
      winningSide,
    });
    expect(result.success).toEqual(success);
  });

  const {
    structures: [consolationStructure],
  } = getDrawStructures({
    drawDefinition,
    stage: CONSOLATION,
    stageSequence: 1,
  });

  const positionAssignmentByesCount = positionAssignmentsOf(consolationStructure)?.filter(
    (assignment) => !!assignment.bye,
  ).length;
  const assignedParticipantIds = positionAssignmentsOf(consolationStructure)
    ?.filter((assignment) => !!assignment.participantId)
    .map((assignment) => assignment.participantId);
  losingParticipantIds?.forEach((participantId) => {
    expect(assignedParticipantIds?.includes(participantId)).toEqual(true);
  });
  expect(positionAssignmentByesCount).toEqual(15);
  expect(assignedParticipantIds?.length).toEqual(3);
});

it('can support USTA Consolation BYE placement', () => {
  const drawSize = 32;
  const seedsCount = 8;
  const participantsCount = 17;

  const { mainStructureId, drawDefinition } = generateFMLC({
    policyDefinitions: SEEDING_USTA,
    participantsCount,
    seedsCount,
    drawSize,
  });

  const {
    structures: [mainStructure],
  } = getDrawStructures({ drawDefinition, stage: MAIN, stageSequence: 1 });
  const roundPositionReadyToScore =
    Math.max(
      ...defined(
        chunkArray(positionAssignmentsOf(mainStructure), 2).find((pair) =>
          pair.every((assignment) => assignment.participantId),
        ),
      ).map((pair) => pair.drawPosition),
    ) / 2;

  const testingSideIndex = roundPositionReadyToScore < 8 ? 0 : 1;
  const secondRoundPositionsReadyToScore = testingSideIndex ? [1, 2] : [7, 8];

  const secondRoundDrawPositions = matchUpsOf(mainStructure)
    ?.filter(
      (matchUp) =>
        matchUp.roundPosition &&
        matchUp.roundNumber === 2 &&
        secondRoundPositionsReadyToScore.includes(matchUp.roundPosition),
    )
    .flatMap((matchUp) => matchUp.drawPositions);
  const participantIds = positionAssignmentsOf(mainStructure)
    ?.filter((assignment) => secondRoundDrawPositions?.includes(assignment.drawPosition))
    .map((assignment) => assignment.participantId);

  const losingParticipantIds = [participantIds?.[1], participantIds?.[3]];

  const completionValues: CompletionValue[] = [
    [1, roundPositionReadyToScore, 2, true],
    [2, secondRoundPositionsReadyToScore[0], 1, true], // side 1 had 1st round BYE, wins matchUp
    [2, secondRoundPositionsReadyToScore[1], 1, true], // side 1 had 1st round BYE, wins matchUp
  ];

  completionValues.forEach((values) => {
    const [roundNumber, roundPosition, winningSide, success] = values;
    const result = completeMatchUp({
      structureId: mainStructureId,
      drawDefinition,
      roundPosition,
      roundNumber,
      winningSide,
    });
    expect(result.success).toEqual(success);
  });

  const {
    structures: [consolationStructure],
  } = getDrawStructures({
    drawDefinition,
    stage: CONSOLATION,
    stageSequence: 1,
  });

  const positionAssignmentByesCount = positionAssignmentsOf(consolationStructure)?.filter(
    (assignment) => !!assignment.bye,
  ).length;
  const assignedParticipantIds = positionAssignmentsOf(consolationStructure)
    ?.filter((assignment) => !!assignment.participantId)
    .map((assignment) => assignment.participantId);

  losingParticipantIds.forEach((participantId) => {
    expect(assignedParticipantIds?.includes(participantId)).toEqual(true);
  });
  expect(positionAssignmentByesCount).toEqual(15);
  expect(assignedParticipantIds?.length).toEqual(3);
});
