import mocksEngine from '@Assemblies/engines/mock';
import addFormats from 'ajv-formats';
import { expect, it } from 'vitest';
import fs from 'fs-extra';
import Ajv from 'ajv';

// constants
import { AD_HOC, ROUND_ROBIN_WITH_PLAYOFF, WIN_RATIO } from '@Constants/drawDefinitionConstants';

/**
 * AN AD HOC PLAYOFF GROUP IS PLACED BY WIN RATIO, AS THE SCHEMA SPELLS IT.
 *
 * A round robin's AD_HOC playoff structure took `WIN_RATIO` from the stats constants (`'winRatio'`, a tally
 * key) instead of the draw constants (`'WIN_RATIO'`), so its `finishingPosition` failed `tournament.schema.json`
 * (`ROUND_OUTCOME` or `WIN_RATIO`), and the readers that compare with the draw constant (lucky draw advancement,
 * round robin playoff completion) did not recognise it.
 */
const ajv = new Ajv({ allowUnionTypes: true, allErrors: true });
ajv.addFormat('date-time', (dateTime: any) => !Number.isNaN(Date.parse(dateTime)));
addFormats(ajv);
const validate = ajv.compile(fs.readJsonSync('./src/global/schema/tournament.schema.json'));

it('an AD_HOC playoff group of a round robin has finishingPosition WIN_RATIO and validates', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { scaledParticipantsCount: 16 },
    drawProfiles: [
      {
        drawType: ROUND_ROBIN_WITH_PLAYOFF,
        drawSize: 16,
        structureOptions: {
          groupSize: 4,
          playoffGroups: [{ finishingPositions: [1], structureName: 'Gold', drawType: AD_HOC }],
        },
      },
    ],
    nonRandom: 1,
  });

  const structures: any[] = tournamentRecord?.events?.[0]?.drawDefinitions?.[0]?.structures ?? [];
  const gold = structures.find((structure) => structure.structureName === 'Gold');
  expect(gold?.finishingPosition).toEqual(WIN_RATIO);

  // a JSON round trip ON PURPOSE: the schema judges the record as it is stored
  // eslint-disable-next-line no-restricted-syntax
  const valid = validate(JSON.parse(JSON.stringify(tournamentRecord)));
  const finishingErrors = (validate.errors ?? []).filter((error: any) =>
    error.instancePath.endsWith('finishingPosition'),
  );
  expect(finishingErrors).toEqual([]);
  expect(valid).toBe(true);
});
