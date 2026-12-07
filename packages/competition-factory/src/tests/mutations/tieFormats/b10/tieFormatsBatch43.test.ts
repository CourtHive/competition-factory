import { generateCollectionMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { getTargetTeamMatchUps } from '@Query/hierarchical/tieFormats/getTargetTeamMatchUps';
import { getItemTieFormat } from '@Query/hierarchical/tieFormats/getItemTieFormat';
import { updateTieFormat } from '@Mutate/tieFormat/updateTieFormat';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import * as tools from '@Assemblies/tools';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { INVALID_MATCHUP, INVALID_TIE_FORMAT } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/matchUpTypes';

const FORMAT = 'SET3-S:6/TB7';

function teamFormat(extra: any = {}): any {
  return {
    tieFormatName: 'Batch',
    winCriteria: { valueGoal: 2 },
    collectionDefinitions: [
      {
        collectionId: 'dbl',
        collectionName: 'Doubles',
        matchUpType: DOUBLES,
        matchUpFormat: FORMAT,
        matchUpCount: 1,
        matchUpValue: 1,
        collectionGroupNumber: 1,
      },
      {
        collectionId: 'sgl',
        collectionName: 'Singles',
        matchUpType: SINGLES,
        matchUpFormat: FORMAT,
        matchUpCount: 2,
        matchUpValue: 1,
      },
    ],
    collectionGroups: [{ groupNumber: 1, groupName: 'Doubles', groupValue: 1 }],
    ...extra,
  };
}

function teamTournament() {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, eventType: TEAM, tieFormat: teamFormat() }],
  });
  tournamentEngine.setState(tournamentRecord);
  return { drawId };
}

describe('comparing tie formats', () => {
  it('reports no group difference between identical formats, and a difference when a group is added', () => {
    teamTournament();
    let result: any = tournamentEngine.compareTieFormats({ ancestor: teamFormat(), descendant: teamFormat() });
    expect(result.descendantDifferences.groupsCount).toEqual(0);
    expect(result.ancestorDifferences.groupsCount).toEqual(0);
    expect(result.different).toEqual(false);

    const grouped = teamFormat();
    grouped.collectionGroups.push({ groupNumber: 2, groupName: 'Singles', groupValue: 1 });
    result = tournamentEngine.compareTieFormats({ ancestor: teamFormat(), descendant: grouped });
    expect(result.descendantDifferences.groupsCount).toEqual(1);
    expect(result.ancestorDifferences.groupsCount).toEqual(-1);
    expect(result.different).toEqual(true);
  });

  it('sums position profiles by matchUpValue and compares equivalent profiles by content', () => {
    teamTournament();
    const profiled = () =>
      teamFormat({
        collectionDefinitions: [
          {
            collectionId: 'sgl',
            matchUpType: SINGLES,
            matchUpFormat: FORMAT,
            matchUpCount: 2,
            collectionValueProfiles: [
              { collectionPosition: 1, matchUpValue: 2 },
              { collectionPosition: 2, matchUpValue: 1 },
            ],
          },
        ],
        collectionGroups: [],
      });
    let result: any = tournamentEngine.compareTieFormats({ ancestor: profiled(), descendant: profiled() });
    expect(result.descendantDifferences.collectionsValue.totalValue).toEqual(3);
    expect(result.valueDifference).toEqual(0);
    expect(result.different).toEqual(false);

    const changed = profiled();
    changed.collectionDefinitions[0].collectionValueProfiles[1].matchUpValue = 0;
    result = tournamentEngine.compareTieFormats({ ancestor: profiled(), descendant: changed });
    expect(result.valueDifference).toEqual(-1);
    expect(result.different).toEqual(true);
  });

  it('treats an omitted count as no matchUps and an omitted format as no format', () => {
    teamTournament();
    const sparse = teamFormat({
      collectionDefinitions: [{ collectionId: 'sgl', matchUpType: SINGLES, collectionValue: 1 }],
      collectionGroups: [],
    });
    const result: any = tournamentEngine.compareTieFormats({ ancestor: teamFormat(), descendant: sparse });
    expect(result.descendantDifferences.collectionsValue.totalMatchUps).toEqual(0);
    expect(result.matchUpCountDifference).toEqual(-3);
    expect(result.matchUpFormatDifferences).toEqual([FORMAT]);
    expect(result.matchUpFormatDifferences).not.toContain(undefined);
  });
});

describe('generating collection lines', () => {
  it('gives each added line its own processCodes list', () => {
    const { drawId } = teamTournament();
    const collectionDefinition = {
      collectionName: 'Extra',
      matchUpType: SINGLES,
      matchUpFormat: FORMAT,
      processCodes: ['RANKED'],
      matchUpCount: 2,
      matchUpValue: 1,
    };
    const result: any = tournamentEngine.addCollectionDefinition({ collectionDefinition, drawId });
    expect(result.success).toEqual(true);
    const lines = result.addedMatchUps.filter(({ processCodes }) => processCodes);
    expect(lines.length).toBeGreaterThan(1);
    lines[0].processCodes.push('EXTRA');
    expect(lines[1].processCodes).toEqual(['RANKED']);
    expect(collectionDefinition.processCodes).toEqual(['RANKED']);
  });

  it('copies processCodes per generated line', () => {
    const collectionDefinition: any = {
      collectionId: 'c',
      matchUpType: SINGLES,
      matchUpCount: 2,
      processCodes: ['RANKED'],
    };
    const lines: any[] = generateCollectionMatchUps({ collectionDefinition, uuids: ['a', 'b'] });
    lines[0].processCodes.push('EXTRA');
    expect(lines[1].processCodes).toEqual(['RANKED']);
    expect(collectionDefinition.processCodes).toEqual(['RANKED']);
  });
});

describe('targeting team matchUps for a team-format edit', () => {
  it('refuses an explicit non-TEAM matchUp', () => {
    const matchUp: any = { matchUpId: 'm1', matchUpType: SINGLES };
    const result: any = getTargetTeamMatchUps({ matchUpId: 'm1', matchUp });
    expect(result.error).toEqual(INVALID_MATCHUP);
    expect(result.targetMatchUps).toBeUndefined();
  });

  it('leaves a TEAM matchUp carrying its own tieFormat untouched by a draw-level group edit', () => {
    const { drawId } = teamTournament();
    const teamMatchUps = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM] } }).matchUps;
    const ownMatchUpId = teamMatchUps[0].matchUpId;

    let result: any = tournamentEngine.addCollectionDefinition({
      collectionDefinition: {
        collectionName: 'Own',
        matchUpType: SINGLES,
        matchUpFormat: FORMAT,
        matchUpCount: 1,
        matchUpValue: 1,
      },
      matchUpId: ownMatchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    const ownBefore = tournamentEngine.findMatchUp({ matchUpId: ownMatchUpId, drawId }).matchUp.tieFormat;
    expect(ownBefore.collectionDefinitions.length).toEqual(3);

    result = tournamentEngine.addCollectionGroup({
      groupDefinition: { groupName: 'Singles', groupValue: 1 },
      collectionIds: ['sgl'],
      drawId,
    });
    expect(result.success).toEqual(true);

    const ownAfter = tournamentEngine.findMatchUp({ matchUpId: ownMatchUpId, drawId }).matchUp.tieFormat;
    expect(ownAfter).toEqual(ownBefore);
    expect(result.skippedMatchUpIds).toEqual([ownMatchUpId]);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    expect(drawDefinition.tieFormat.collectionGroups.length).toEqual(2);
  });
});

describe('validating tie formats', () => {
  it('reports duplicate collection ids in errors', () => {
    const tieFormat = teamFormat();
    tieFormat.collectionDefinitions[1].collectionId = 'dbl';
    const result: any = tools.formats.validateTieFormat({ tieFormat });
    expect(result.error).toEqual(INVALID_TIE_FORMAT);
    expect(result.context.errors.length).toBeGreaterThan(0);
    expect(result.context.errors.join(' ')).toContain('dbl');
  });

  it('returns a result for a format holding a null collection', () => {
    const tieFormat = teamFormat();
    tieFormat.collectionDefinitions.push(null);
    let result: any;
    expect(() => (result = tools.formats.validateTieFormat({ tieFormat }))).not.toThrow();
    expect(result.error).toEqual(INVALID_TIE_FORMAT);
    expect(result.context.errors.length).toBeGreaterThan(0);
  });
});

describe('resolving an item tie format', () => {
  it('finds a structure format held on the event when no draw is given', () => {
    const tieFormat = { ...teamFormat(), tieFormatId: 'tf1' };
    const structure: any = { structureId: 's1', tieFormatId: 'tf1' };
    const event: any = { eventId: 'e1', tieFormats: [tieFormat] };
    let result: any;
    expect(
      () => (result = getItemTieFormat({ item: { matchUpId: 'm1' }, structure, event, drawDefinition: undefined })),
    ).not.toThrow();
    expect(result).toEqual(tieFormat);
  });
});

describe('internal tie format updater', () => {
  it('generates the line of a collection that is new to a matchUp', () => {
    const { drawId } = teamTournament();
    const { drawDefinition, event } = tournamentEngine.getEvent({ drawId });
    const matchUp = drawDefinition.structures[0].matchUps.find(({ matchUpType }) => matchUpType === TEAM);
    const linesBefore = matchUp.tieMatchUps.length;

    const tieFormat = teamFormat();
    tieFormat.collectionDefinitions.push({
      collectionId: 'new',
      matchUpType: SINGLES,
      matchUpFormat: FORMAT,
      matchUpCount: 1,
      matchUpValue: 1,
    });
    const result: any = updateTieFormat({ drawDefinition, tieFormat, matchUp, event });
    expect(result.success).toEqual(true);
    const newLines = matchUp.tieMatchUps.filter(({ collectionId }) => collectionId === 'new');
    expect(newLines.length).toEqual(1);
    expect(matchUp.tieMatchUps.length).toEqual(linesBefore + 1);
  });
});

describe('collection group edits that are refused', () => {
  function scoredTeamTournament() {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, tieFormat: resolveTieFormat(tieFormatConstants.USTA_BREWER_CUP), eventType: TEAM }],
      policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
    });
    tournamentEngine.setState(tournamentRecord);

    const teamMatchUp = tournamentEngine.allTournamentMatchUps({
      matchUpFilters: { matchUpTypes: [TEAM], roundNumbers: [1] },
    }).matchUps[0];
    const line = teamMatchUp.tieMatchUps.find(({ matchUpType }) => matchUpType === DOUBLES);
    const outcome = {
      winningSide: 1,
      score: {
        scoreStringSide1: '8-1',
        scoreStringSide2: '1-8',
        sets: [{ setNumber: 1, side1Score: 8, side2Score: 1, winningSide: 1 }],
      },
    };
    const result: any = tournamentEngine.setMatchUpStatus({ matchUpId: line.matchUpId, outcome, drawId });
    expect(result.success).toEqual(true);
    return { drawId, teamMatchUpId: teamMatchUp.matchUpId };
  }

  function storedDraw(drawId: string) {
    return JSON.stringify(tournamentEngine.getEvent({ drawId }).drawDefinition);
  }

  it('leaves the stored draw unchanged when the new group fails validation', () => {
    const { drawId, teamMatchUpId } = scoredTeamTournament();
    const pinned = tournamentEngine.findMatchUp({ matchUpId: teamMatchUpId, drawId }).matchUp;
    expect(pinned.tieFormat).toBeDefined();
    const before = storedDraw(drawId);

    const { event } = tournamentEngine.getEvent({ drawId });
    const collectionIds = event.tieFormat.collectionDefinitions
      .filter(({ collectionGroupNumber }) => !collectionGroupNumber)
      .map(({ collectionId }) => collectionId);
    const result: any = tournamentEngine.addCollectionGroup({
      groupDefinition: { groupName: 'Invalid', groupValue: 'a' },
      collectionIds,
      drawId,
    });
    expect(result.error).toEqual(INVALID_TIE_FORMAT);
    expect(storedDraw(drawId)).toEqual(before);
  });
});
