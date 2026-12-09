import { TEMPLATE_SEEDING_ITF as SEEDING_ITF } from '@courthive/competition-catalogue';
import { defined } from '@Tests/helpers/defined';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants and fixtures
import type { EventTypeUnion, Participant } from '@Types/tournamentTypes';
import type { AvoidancePolicy, PolicyAttribute } from '@Types/policyShapes';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { POLICY_TYPE_AVOIDANCE } from '@Constants/policyConstants';
import type { MockParticipantsProfile } from '@Types/mocksTypes';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import { RANKING } from '@Constants/scaleConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';

/**
 *
 * @param {object} avoidance - an avoidance policy
 * @param {string} eventType - DOUBLES or SINGLES; controls what type of event is generated
 * @param {string} participantType = INDIVIDUAL or PAIR; used to filter participants for draw generation
 *
 * @param {number} valuesCount - how many variations to generate for each value type
 * @param {number} participantsCount - how many participants to place in the draw
 * @param {string} drawType - type of draw to generate
 *
 */

export function avoidanceTest(
  params: Pick<MockParticipantsProfile, 'participantType' | 'sex' | 'participantsCount' | 'valuesInstanceLimit'> & {
    avoidance: Omit<AvoidancePolicy, 'policyAttributes'> & {
      policyAttributes?: (Omit<PolicyAttribute, 'directive'> & { directive?: string })[];
    };
    eventType: EventTypeUnion;
    valuesCount?: number;
    drawType?: string;
    seedsCount?: number;
  },
) {
  const { avoidance, eventType, participantType, sex } = params;
  const { valuesCount = 10, valuesInstanceLimit, participantsCount = 32, drawType = SINGLE_ELIMINATION } = params;

  // an explicit zero requests no seeds; only an omitted seedsCount takes the default of a quarter of the entrants
  const seedsCount = params.seedsCount ?? participantsCount / 4;

  // inContext participants carry their hydrated individualParticipants
  const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
    startDate: '2020-01-01',
    endDate: '2020-01-06',

    participantsProfile: {
      nationalityCodesCount: valuesCount,
      valuesInstanceLimit,
      participantsCount,
      participantType,
      inContext: true,
      sex,

      addressProps: {
        citiesCount: valuesCount,
        statesCount: valuesCount,
        postalCodesCount: valuesCount,
      },
    },
  });

  const { participants } = tournamentRecord;

  tournamentEngine.setState(tournamentRecord);

  const drawSize = 32;
  const category = { categoryName: 'U18' };

  const eventParticipantType = (eventType === SINGLES && INDIVIDUAL) || (DOUBLES && PAIR);

  const relevantParticipants = defined(participants, 'participants')
    .filter((participant: Participant) => participant.participantType === eventParticipantType)
    .slice(0, seedsCount);

  relevantParticipants.forEach((participant: Participant, index: number) => {
    const scaleItem = {
      scaleValue: index + 1,
      scaleName: category.categoryName,
      scaleType: RANKING,
      eventType: eventType,
    };

    const { participantId } = participant;
    tournamentEngine.setParticipantScaleItem({ participantId, scaleItem });
  });

  const event = {
    eventName: 'Test Event',
    category,
    eventType,
  };

  let result = tournamentEngine.addEvent({ event });
  const { event: eventResult, success } = result;
  const { eventId } = eventResult;
  expect(success).toEqual(true);

  const eventParticipants = defined(participants, 'participants').filter(
    (participant: Participant) => participant.participantType === eventParticipantType,
  );
  const participantIds = eventParticipants.map((p: Participant) => p.participantId);
  result = tournamentEngine.addEventEntries({ eventId, participantIds });
  expect(result.success).toEqual(true);

  const values = {
    policyDefinitions: { [POLICY_TYPE_AVOIDANCE]: avoidance, ...SEEDING_ITF },
    event: eventResult,
    automated: true,
    seedsCount,
    drawSize,
    drawType,
    eventId,
  };
  const { error, conflicts, drawDefinition } = tournamentEngine.generateDrawDefinition(values);

  result = tournamentEngine.addDrawDefinition({ eventId, drawDefinition });
  expect(result.success).toEqual(true);

  const upcomingMatchUps = tournamentEngine.drawMatchUps({
    drawId: drawDefinition.drawId,
    inContext: true,
  }).upcomingMatchUps;
  const report = upcomingMatchUps.map((m: HydratedMatchUp) => ({
    drawPositions: m.drawPositions,
    seeds: m.sides?.map((s: HydratedSide) => s.seedValue || ''),
    // a participant has no `name`: its name is participantName
    names: m.sides?.map((s: HydratedSide) => s.participant?.participantName),
    ioc: m.sides?.map((s: HydratedSide) => {
      if (eventType === DOUBLES) {
        return s.participant?.individualParticipants?.map((i) => i.person?.nationalityCode);
      } else {
        return s.participant?.person?.nationalityCode;
      }
    }),
  }));

  return { conflicts, drawDefinition, error, participants, report };
}
