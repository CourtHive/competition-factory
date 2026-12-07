import { getEventAlternateParticipantIds } from '@Query/drawDefinition/matchUpActions/getEventAlternateParticipantids';
import { getAllPositionedParticipantIds, structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { hasPropagatedExitDownstream } from '@Query/drawDefinition/hasPropagatedExitDownstream';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { getRoundLinks } from '@Query/drawDefinition/linkGetter';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { validDrawPositions } from '@Validators/validDrawPositions';
import { validMatchUp } from '@Validators/validMatchUp';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import { ABANDONED, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { ALTERNATE } from '@Constants/entryStatusConstants';
import { EXIT } from '@Constants/matchUpActionConstants';
import { SINGLES, TEAM } from '@Constants/matchUpTypes';
import {
  CANNOT_MODIFY_TIEFORMAT,
  INVALID_VALUES,
  MISSING_ROUND_NUMBER,
  MISSING_STAGE,
  MISSING_TARGET_LINK,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

const { COLLEGE_D3 } = tieFormatConstants;

const collectionDefinition = {
  collectionName: 'Extra',
  matchUpType: SINGLES,
  matchUpFormat: 'SET1-S:6/TB7',
  matchUpCount: 1,
  matchUpValue: 1,
};

function teamDrawWithStoredStatus(matchUpStatus: string) {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(COLLEGE_D3) }],
  });
  const drawDefinition: any = (tournamentRecord as any).events[0].drawDefinitions[0];
  const teamMatchUp = drawDefinition.structures[0].matchUps.find((m: any) => m.roundNumber === 1);
  teamMatchUp.matchUpStatus = matchUpStatus;
  tournamentEngine.setState(tournamentRecord);
  return { drawId, matchUpId: teamMatchUp.matchUpId, rubbers: teamMatchUp.tieMatchUps.length };
}

const storedTieMatchUpsCount = (matchUpId: string) =>
  tournamentEngine.findMatchUp({ matchUpId, inContext: false }).matchUp.tieMatchUps.length;

describe('adding a collection to a dual completed without a winner', () => {
  it.each([DOUBLE_WALKOVER, ABANDONED])('leaves a %s dual alone across the draw', (matchUpStatus) => {
    const { drawId, matchUpId, rubbers } = teamDrawWithStoredStatus(matchUpStatus);
    expect(rubbers).toEqual(9);
    const result: any = tournamentEngine.addCollectionDefinition({
      updateInProgressMatchUps: false,
      collectionDefinition,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(storedTieMatchUpsCount(matchUpId)).toEqual(9);
  });

  it.each([DOUBLE_WALKOVER, ABANDONED])('refuses a %s dual addressed directly', (matchUpStatus) => {
    const { drawId, matchUpId } = teamDrawWithStoredStatus(matchUpStatus);
    const result: any = tournamentEngine.addCollectionDefinition({
      updateInProgressMatchUps: false,
      collectionDefinition,
      matchUpId,
      drawId,
    });
    expect(result.error).toEqual(CANNOT_MODIFY_TIEFORMAT);
    expect(storedTieMatchUpsCount(matchUpId)).toEqual(9);
  });
});

describe('playoff positions filled', () => {
  it('a consolation holding one loser is not filled', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 }],
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;
    const firstRound = tournamentEngine.allTournamentMatchUps({
      matchUpFilters: { structureIds: [structureId], roundNumbers: [1] },
    }).matchUps;
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    let result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: firstRound[0].matchUpId, outcome });
    expect(result.success).toEqual(true);

    result = tournamentEngine.allPlayoffPositionsFilled({ drawId, structureId });
    expect(result).toEqual(false);
  });
});

describe('qualifying eligibility', () => {
  it('refuses a structure the draw does not have', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 16 }], setState: true });
    const result: any = tournamentEngine.isValidForQualifying({ structureId: 'nonexistent', drawId });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
    expect(result.valid).toBeUndefined();
  });
});

describe('match actions side number', () => {
  function drawWithLoneParticipant() {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const matchUps = tournamentEngine.allTournamentMatchUps().matchUps;
    const first = matchUps.find((m: any) => m.roundNumber === 1);
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: first.matchUpId, outcome });
    expect(result.success).toEqual(true);
    const final = tournamentEngine.allTournamentMatchUps().matchUps.find((m: any) => m.roundNumber === 2);
    return { drawId, matchUpId: final.matchUpId };
  }

  it('refuses side number 0 as it refuses 3', () => {
    const { drawId, matchUpId } = drawWithLoneParticipant();
    let result: any = tournamentEngine.matchUpActions({ drawId, matchUpId, sideNumber: 3 });
    expect(result.error).toEqual(INVALID_VALUES);
    result = tournamentEngine.matchUpActions({ drawId, matchUpId, sideNumber: 0 });
    expect(result.error).toEqual(INVALID_VALUES);
    result = tournamentEngine.matchUpActions({ drawId, matchUpId, sideNumber: 1 });
    expect(result.success).toEqual(true);
  });

  it('never offers NaN as the winning side of an exit', () => {
    const { drawId, matchUpId } = drawWithLoneParticipant();
    let result: any = tournamentEngine.matchUpActions({ drawId, matchUpId });
    const exit = result.validActions.find((action: any) => action.type === EXIT);
    expect([1, 2]).toContain(exit?.payload.outcome.winningSide);

    const inContextDrawMatchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const target = inContextDrawMatchUps.find((m: any) => m.matchUpId === matchUpId);
    const present = target.sides.find((side: any) => side.participantId);
    delete present.sideNumber;

    result = tournamentEngine.matchUpActions({ drawId, matchUpId, inContextDrawMatchUps });
    expect(result.success).toEqual(true);
    const exits = result.validActions.filter((action: any) => action.type === EXIT);
    for (const action of exits) {
      expect(Number.isNaN(action.payload.outcome.winningSide)).toEqual(false);
      expect(Number.isNaN(action.payload.exitingSideNumber)).toEqual(false);
    }
  });
});

describe('assigned draw positions', () => {
  it('counts a qualifier seat with bye false as assigned', () => {
    const structure: any = {
      structureId: 's',
      stage: MAIN,
      positionAssignments: [
        { drawPosition: 1, participantId: 'p1' },
        { drawPosition: 2, qualifier: true, bye: false },
      ],
    };
    const result: any = structureAssignedDrawPositions({ structure });
    expect(result.assignedPositions.length + result.unassignedPositions.length).toEqual(2);
    expect(result.assignedPositions.length).toEqual(2);
    expect(result.allPositionsAssigned).toEqual(true);
  });

  it('returns an error for a missing structure rather than reporting it fully assigned', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const result: any = structureAssignedDrawPositions({ drawDefinition, structureId: 'nonexistent' });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
    expect(result.allPositionsAssigned).toEqual(false);
  });

  it('does not group a stageless structure under "undefined"', () => {
    const drawDefinition: any = {
      drawId: 'd',
      structures: [
        { structureId: 'a', stage: MAIN, positionAssignments: [{ drawPosition: 1, participantId: 'p1' }] },
        { structureId: 'b', positionAssignments: [{ drawPosition: 1, participantId: 'p2' }] },
      ],
    };
    const result: any = getAllPositionedParticipantIds({ drawDefinition });
    expect(Object.keys(result.stagePositionedParticipantIds ?? {})).not.toContain('undefined');
    expect(result.error).toEqual(MISSING_STAGE);
    expect(result.allPositionedParticipantIds).toEqual(['p1', 'p2']);
  });
});

describe('empty draw position stored as null', () => {
  it('is accepted by both validators', () => {
    const matchUp = { matchUpId: 'm', drawPositions: [1, null] };
    expect(validMatchUp(matchUp)).toEqual(true);
    expect(validDrawPositions({ matchUps: [matchUp] })).toEqual(true);
    expect(validDrawPositions({ matchUps: [{ drawPositions: [1, undefined] }] })).toEqual(true);
  });
});

describe('round links without a round number', () => {
  function fmlc() {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 }],
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    return { drawId, drawDefinition, structureId: drawDefinition.structures[0].structureId };
  }

  it('returns an error rather than dropping round-numbered links', () => {
    const { drawDefinition, structureId } = fmlc();
    const result: any = getRoundLinks({ drawDefinition, structureId });
    expect(result.error).toEqual(MISSING_ROUND_NUMBER);
    expect(getRoundLinks({ drawDefinition, structureId, roundNumber: 1 }).links.source.length).toBeGreaterThan(0);
  });

  it('position targets for a matchUp missing its round number is an error', () => {
    const { drawId, drawDefinition, structureId } = fmlc();
    const inContextDrawMatchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const source = inContextDrawMatchUps.find((m: any) => m.structureId === structureId && m.roundNumber === 1);
    const withTargets: any = positionTargets({ matchUpId: source.matchUpId, drawDefinition, inContextDrawMatchUps });
    expect(withTargets.targetLinks.loserTargetLink).toBeDefined();

    delete source.roundNumber;
    const result: any = positionTargets({ matchUpId: source.matchUpId, drawDefinition, inContextDrawMatchUps });
    expect(result.error).toEqual(MISSING_ROUND_NUMBER);
  });
});

describe('propagated exit check without target data', () => {
  it('returns an error instead of throwing', () => {
    let result: any;
    expect(() => (result = hasPropagatedExitDownstream({ matchUpsMap: { drawMatchUps: [] } }))).not.toThrow();
    expect(result.error).toEqual(MISSING_TARGET_LINK);
    expect(() => (result = hasPropagatedExitDownstream({ targetData: {} }))).not.toThrow();
    expect(result.error).toEqual(MISSING_TARGET_LINK);
    expect(hasPropagatedExitDownstream({ targetData: { targetMatchUps: {} } })).toEqual(false);
  });
});

describe('event alternates', () => {
  it('does not throw for an alternate entry when there is no structure', () => {
    const eventEntries = [{ participantId: 'p1', entryStatus: ALTERNATE }];
    let result: any;
    expect(() => (result = getEventAlternateParticipantIds({ eventEntries, structure: undefined }))).not.toThrow();
    expect(result).toEqual([]);
  });
});
