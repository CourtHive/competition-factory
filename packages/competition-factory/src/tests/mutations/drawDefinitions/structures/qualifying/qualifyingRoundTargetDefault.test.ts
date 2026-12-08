import { generateQualifyingStructures } from '@Generators/drawDefinitions/drawTypes/generateQualifyingStructures';
import { getQualifyingEntryPlan } from '@Helpers/entries/getQualifyingEntryPlan';
import { validateEntryProfile } from '@Validators/validateEntryProfile';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { FEED_IN, MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';

// a FEED_IN MAIN of 48: 32 positions in round 1 and 16 fed into round 2
const roundOneProfile = () => ({ structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] });
const roundTwoProfile = () => ({ roundTarget: 2, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] });

function generateFeedInWithQualifying(qualifyingProfiles: any[]) {
  const {
    tournamentRecord,
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({ eventProfiles: [{ participantsProfile: { participantsCount: 80 } }] });
  tournamentEngine.setState(tournamentRecord);
  return tournamentEngine.generateDrawDefinition({ drawType: FEED_IN, drawSize: 48, qualifyingProfiles, eventId });
}

// which MAIN round each qualifying structure feeds, keyed by the qualifying structure's drawSize
function roundTargetsByDrawSize(drawDefinition) {
  const structures = drawDefinition.structures;
  const mainStructureId = structures.find(({ stage }) => stage === MAIN).structureId;
  return Object.fromEntries(
    drawDefinition.links
      .filter(({ target }) => target.structureId === mainStructureId)
      .map(({ source, target }) => {
        const source_ = structures.find(({ structureId }) => structureId === source.structureId);
        return [source_.positionAssignments.length, target.roundNumber];
      }),
  );
}

describe('an omitted qualifying roundTarget is round 1', () => {
  it('resolves the same whichever order the profiles are given in', () => {
    const omittedFirst: any = generateFeedInWithQualifying([roundOneProfile(), roundTwoProfile()]);
    const omittedLast: any = generateFeedInWithQualifying([roundTwoProfile(), roundOneProfile()]);
    expect(omittedFirst.success).toEqual(true);
    expect(omittedLast.success).toEqual(true);

    expect(roundTargetsByDrawSize(omittedFirst.drawDefinition)).toEqual({ 16: 1, 8: 2 });
    expect(roundTargetsByDrawSize(omittedLast.drawDefinition)).toEqual({ 16: 1, 8: 2 });

    const names = (result) => result.drawDefinition.structures.map(({ structureName }) => structureName);
    expect(names(omittedLast)).toEqual(names(omittedFirst));
  });

  it('builds a FEED_IN MAIN whose round 2 profile is given before the one that omits its roundTarget', () => {
    const result: any = generateFeedInWithQualifying([roundTwoProfile(), roundOneProfile()]);
    expect(result.success).toEqual(true);
    const qualifying = result.drawDefinition.structures.filter(({ stage }) => stage === QUALIFYING);
    expect(qualifying.map(({ roundTarget }) => roundTarget).sort((a, b) => a - b)).toEqual([1, 2]);
    expect(qualifying.map(({ structureName }) => structureName).sort((a, b) => a.localeCompare(b))).toEqual([
      'Qualifying 1-1',
      'Qualifying 2-1',
    ]);
  });

  it('plans mock qualifying entries with the same resolution', () => {
    const plan = (profiles) => getQualifyingEntryPlan(profiles).map(({ roundTarget }) => roundTarget);
    expect(plan([roundOneProfile(), roundTwoProfile()])).toEqual([1, 2]);
    expect(plan([roundTwoProfile(), roundOneProfile()])).toEqual([1, 2]);
  });
});

describe('two qualifying profiles that resolve to the same roundTarget are parallel qualifying structures', () => {
  const duplicates = {
    'explicit [1, 1]': () => [
      { ...roundOneProfile(), roundTarget: 1 },
      { ...roundOneProfile(), roundTarget: 1 },
    ],
    'omitted [none, none]': () => [roundOneProfile(), roundOneProfile()],
  };

  for (const [label, profiles] of Object.entries(duplicates)) {
    it(`generateDrawDefinition builds both, with distinct names, for ${label}`, () => {
      const result: any = generateFeedInWithQualifying(profiles());
      expect(result.success).toEqual(true);
      const qualifying = result.drawDefinition.structures.filter(({ stage }) => stage === QUALIFYING);
      expect(qualifying.map(({ structureName }) => structureName)).toEqual(['Qualifying 1A-1', 'Qualifying 1B-1']);
      expect(roundTargetsByDrawSize(result.drawDefinition)).toEqual({ 16: 1 });
      expect(result.drawDefinition.links.filter(({ target }) => target.roundNumber === 1).length).toEqual(2);
    });

    it(`generateQualifyingStructures builds both for ${label}`, () => {
      const result: any = generateQualifyingStructures({ qualifyingProfiles: profiles() });
      expect(result.success).toEqual(true);
      expect(result.structures.map(({ structureName }) => structureName)).toEqual([
        'Qualifying 1A-1',
        'Qualifying 1B-1',
      ]);
      expect(result.qualifiersCount).toEqual(8);
    });

    it(`validateEntryProfile accepts ${label}`, () => {
      expect(validateEntryProfile({ qualifyingProfiles: profiles() }).success).toEqual(true);
    });
  }

  it('validateEntryProfile accepts distinct resolved roundTargets', () => {
    expect(validateEntryProfile({ qualifyingProfiles: [roundTwoProfile(), roundOneProfile()] }).success).toEqual(true);
  });
});

describe("the caller's qualifyingProfiles are not reordered", () => {
  const callerProfiles = () => [
    { roundTarget: 2, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] },
    {
      roundTarget: 1,
      structureProfiles: [
        { stageSequence: 2, drawSize: 16, qualifyingPositions: 4 },
        { stageSequence: 1, drawSize: 16, qualifyingPositions: 8 },
      ],
    },
  ];

  it('by generateDrawDefinition', () => {
    const qualifyingProfiles = callerProfiles();
    const before = structuredClone(qualifyingProfiles);
    const result: any = generateFeedInWithQualifying(qualifyingProfiles);
    expect(result.success).toEqual(true);
    expect(qualifyingProfiles).toEqual(before);
  });

  it('by generateQualifyingStructures', () => {
    const qualifyingProfiles = callerProfiles();
    const before = structuredClone(qualifyingProfiles);
    const result: any = generateQualifyingStructures({ qualifyingProfiles });
    expect(result.success).toEqual(true);
    expect(qualifyingProfiles).toEqual(before);
  });
});
