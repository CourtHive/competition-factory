import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import type { TieFormat } from '@Types/tournamentTypes';

const { COLLEGE_D3 } = tieFormatConstants;

/** a tieFormat as a matchUp is scored by it: its registration id is not part of the format */
const format = ({ tieFormatId: _tieFormatId, ...tieFormat }: TieFormat) => tieFormat;

it.each([{ collectionName: 'Consolation Doubles' }, { matchUpFormat: 'SET3-S:6/TB7' }])(
  'keeps the tieFormat each TEAM matchUp inherits from its structure, draw or event: %o',
  (modification) => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawSize: 8,
          eventType: TEAM,
          drawType: FIRST_MATCH_LOSER_CONSOLATION,
          tieFormat: resolveTieFormat(COLLEGE_D3),
        },
      ],
      setState: true,
    });

    const { drawDefinition, event } = tournamentEngine.getEvent({ drawId });
    const [mainStructure, consolationStructure] = drawDefinition.structures;
    const collectionId = event.tieFormat.collectionDefinitions[0].collectionId;

    // the consolation structure's matchUps inherit a tieFormat of its own; the main structure's inherit the event's
    const modified = tournamentEngine.modifyCollectionDefinition({
      structureId: consolationStructure.structureId,
      ...modification,
      collectionId,
      drawId,
    });
    expect(modified.success).toEqual(true);

    const teamMatchUps = () =>
      tournamentEngine.allDrawMatchUps({ drawId, matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] } }).matchUps ?? [];
    const effectiveTieFormats = () =>
      Object.fromEntries(
        teamMatchUps().map(({ matchUpId }) => [
          matchUpId,
          format(tournamentEngine.getTieFormat({ drawId, matchUpId }).tieFormat),
        ]),
      );

    // every TEAM matchUp inherits: none holds a tieFormat of its own
    expect(teamMatchUps().every((matchUp) => !matchUp.tieFormat && !matchUp.tieFormatId)).toBe(true);
    const before = effectiveTieFormats();
    const formatsOf = (structureId: string) =>
      tournamentEngine
        .getAllStructureMatchUps({ drawId, structureId, matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] } })
        .matchUps.map(({ matchUpId }) => before[matchUpId]);
    // two distinct tieFormats are in play: the consolation structure's matchUps inherit the modified one
    const structureFormats = (structureId: string) => new Set(formatsOf(structureId).map((f) => JSON.stringify(f)));
    expect(structureFormats(consolationStructure.structureId).size).toEqual(1);
    expect(structureFormats(mainStructure.structureId).size).toEqual(1);
    expect(structureFormats(consolationStructure.structureId)).not.toEqual(structureFormats(mainStructure.structureId));
    expect(formatsOf(consolationStructure.structureId)[0].collectionDefinitions[0]).toMatchObject(modification);

    const result = tournamentEngine.aggregateTieFormats();
    expect(result.success).toEqual(true);

    expect(effectiveTieFormats()).toEqual(before);
    // the two formats are registered on the event, and each matchUp names the one it inherited
    const { event: aggregated } = tournamentEngine.getEvent({ drawId });
    expect(aggregated.tieFormats.length).toEqual(2);
    const registered = (tieFormatId?: string) =>
      aggregated.tieFormats.find((tieFormat: TieFormat) => tieFormat.tieFormatId === tieFormatId);
    for (const matchUp of teamMatchUps()) {
      expect(matchUp.tieFormat).toBeUndefined();
      expect(format(registered(matchUp.tieFormatId))).toEqual(before[matchUp.matchUpId]);
    }
  },
);
