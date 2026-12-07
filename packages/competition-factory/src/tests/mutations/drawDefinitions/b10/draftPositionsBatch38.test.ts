import { assignSeed } from '@Mutate/drawDefinitions/entryGovernor/seedAssignment';
import { resolveDrawPositions } from '@Helpers/positioning/drawPositionsResolver';
import { createSeededRandom, setRandomSource } from '@Tools/prng';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DRAFT_STATE } from '@Constants/extensionConstants';

function setupDraft({ participantsCount = 8, seedsCount = 2, tierCount = 2 } = {}) {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, participantsCount, seedsCount, automated: { seedsOnly: true } }],
    participantsProfile: { participantsCount },
  });
  tournamentEngine.setState(tournamentRecord);
  const init: any = tournamentEngine.initializeDraft({ drawId, tierCount, preferencesCount: 3 });
  expect(init.success).toEqual(true);
  return { drawId, init };
}

// edits the stored record, as an imported or concurrently changed record would arrive
function editStoredDraw(drawId: string, edit: (drawDefinition: any, draftState: any) => void) {
  const record = tournamentEngine.getTournament().tournamentRecord;
  const drawDefinition = record.events
    .flatMap((e: any) => e.drawDefinitions ?? [])
    .find((d: any) => d.drawId === drawId);
  const draftState =
    drawDefinition.draftState ?? drawDefinition.extensions?.find((x: any) => x.name === DRAFT_STATE)?.value;
  edit(drawDefinition, draftState);
  tournamentEngine.setState(record);
}

function storedAssignments(drawId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return drawDefinition.structures[0].positionAssignments;
}

describe('draft position resolution', () => {
  afterEach(() => setRandomSource());

  it('refuses a tier with more entrants than free seats, leaving the draft and the draw unchanged', () => {
    const { drawId } = setupDraft();
    editStoredDraw(drawId, (drawDefinition) => {
      for (const assignment of drawDefinition.structures[0].positionAssignments) {
        if (!assignment.participantId) assignment.bye = true;
      }
    });
    const before = storedAssignments(drawId);

    const result: any = tournamentEngine.resolveDraftPositions({ drawId });
    expect(result.error).toEqual(INVALID_VALUES);

    const { draftState } = tournamentEngine.getDraftState({ drawId });
    expect(draftState.status).not.toEqual('COMPLETED');
    expect(draftState.tiers.every((tier: any) => !tier.resolved)).toEqual(true);
    expect(storedAssignments(drawId)).toEqual(before);
  });

  it('refuses a placement for a participant who is not in the tournament before writing anything', () => {
    const { drawId } = setupDraft();
    editStoredDraw(drawId, (_drawDefinition, draftState) => {
      draftState.tiers[0].participantIds[0] = 'not-a-participant';
    });
    const before = storedAssignments(drawId);

    const result: any = tournamentEngine.resolveDraftPositions({ drawId });
    expect(result.error).toBeDefined();
    expect(result.errors).toBeUndefined();

    const { draftState } = tournamentEngine.getDraftState({ drawId });
    expect(draftState.status).not.toEqual('COMPLETED');
    expect(draftState.tiers.every((tier: any) => !tier.resolved)).toEqual(true);
    expect(storedAssignments(drawId)).toEqual(before);
  });

  it('keeps every assigned position in the final report when tiers are resolved one at a time', () => {
    const { drawId, init } = setupDraft();
    expect(init.tiers.map((tier: any) => tier.participantIds.length)).toEqual([3, 3]);

    expect(tournamentEngine.resolveDraftPositions({ drawId, tierIndex: 0 }).success).toEqual(true);
    expect(tournamentEngine.resolveDraftPositions({ drawId, tierIndex: 1 }).success).toEqual(true);

    const { draftState } = tournamentEngine.getDraftState({ drawId });
    expect(draftState.status).toEqual('COMPLETED');
    expect(draftState.transparencyReport).toHaveLength(6);
    for (const row of draftState.transparencyReport) expect(row.assignedPosition).toBeGreaterThan(0);
  });

  it('refuses a fractional tier index', () => {
    const { drawId } = setupDraft();
    const result: any = tournamentEngine.resolveDraftPositions({ drawId, tierIndex: 0.5 });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it("uses the caller's random source when preferences compete", () => {
    const { drawId, init } = setupDraft({ tierCount: 1 });
    const contested = init.unassignedDrawPositions.slice(0, 3);
    for (const participantId of init.tiers[0].participantIds) {
      tournamentEngine.setDrawPositionPreferences({ drawId, participantId, preferences: contested });
    }

    const preview = () =>
      tournamentEngine.resolveDraftPositions({ drawId, applyResults: false, random: createSeededRandom(7) })
        .drawPositionResolutions;

    setRandomSource(1);
    const first = preview();
    setRandomSource(2);
    const second = preview();
    expect(second).toEqual(first);
  });
});

describe('preference resolver', () => {
  const assignments = (occupied: Record<number, string>) =>
    [1, 2, 3, 4].map((drawPosition) => ({ drawPosition, participantId: occupied[drawPosition] }));

  it('never awards an occupied or nonexistent position', () => {
    const { drawPositionResolutions } = resolveDrawPositions({
      positionAssignments: assignments({ 1: 'seeded' }),
      participantFactors: { a: { preferences: [1, 2] }, b: { preferences: [9, 3] } },
      random: createSeededRandom(3),
    });
    expect(drawPositionResolutions[1]).toBeUndefined();
    expect(drawPositionResolutions[9]).toBeUndefined();
    expect(Object.keys(drawPositionResolutions).map(Number).sort()).toEqual([2, 3]);
  });

  it('counts only the random placements it made and names the entrants it could not place', () => {
    const { drawPositionResolutions, report } = resolveDrawPositions({
      positionAssignments: assignments({ 1: 'x', 2: 'y', 3: 'z' }),
      participantFactors: { a: { preferences: [] }, b: { preferences: [] } },
      random: createSeededRandom(5),
    });
    expect(Object.keys(drawPositionResolutions)).toEqual(['4']);
    expect(report.randomAssignment).toEqual(1);
    expect(report.unplacedParticipantIds).toHaveLength(1);
  });
});

describe('seed assignment reads', () => {
  it('ignores an unrelated participant time item that has no type', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    const record: any = tournamentRecord;
    const participantId = record.events[0].entries[0].participantId;
    const participant = record.participants.find((p: any) => p.participantId === participantId);
    participant.timeItems = [{ itemValue: 'untyped', createdAt: new Date().toISOString() }];
    tournamentEngine.setState(tournamentRecord);

    const result: any = tournamentEngine.getParticipants({ withSeeding: true, withEvents: true });
    expect(result.success).toEqual(true);
    expect(drawId).toBeDefined();
  });

  it('refuses a seed for a structure that does not exist', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    tournamentEngine.setState(tournamentRecord);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const participantId = drawDefinition.entries[0].participantId;

    const result: any = assignSeed({ drawDefinition, structureId: 'missing', participantId, seedNumber: 1 });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  });
});
