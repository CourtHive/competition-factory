import { refreshLadderRatings } from '@Mutate/ladder/refreshLadderRatings';
import { processEventEntry } from '@Query/participant/processEventEntry';
import { getSeedValue } from '@Query/participant/getSeedValue';
import { defined } from '@Tests/helpers/defined';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import * as tools from '@Assemblies/tools';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_POLICY_DEFINITION, PARTICIPANT_NOT_FOUND } from '@Constants/errorConditionConstants';
import { BY_RATING, RANK, RATING as RATING_ORDERING } from '@Constants/ladderConstants';
import { DYNAMIC, RATING, SCALE, SEEDING } from '@Constants/scaleConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { POLICY_TYPE_LADDER } from '@Constants/policyConstants';
import { LADDER } from '@Constants/drawDefinitionConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';
import type { Event } from '@Types/tournamentTypes';
import { ELO, UTR, WTN } from '@Constants/ratingConstants';

const ratingType = (scaleName: string) => `${SCALE}.${RATING}.${SINGLES_EVENT}.${scaleName}`;

function withStoredParticipant(edit: (participants: any[]) => void) {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 4 }, setState: true });
  const { tournamentRecord } = tournamentEngine.getTournament();
  const participants = defined(tournamentRecord?.participants, 'participants');
  edit(participants);
  tournamentEngine.setState(tournamentRecord);
  return participants.map((p: any) => p.participantId);
}

function ratingsOf(participantId: string) {
  const { participants } = tournamentEngine.getParticipants({
    participantFilters: { participantIds: [participantId] },
    withScaleValues: true,
  });
  return participants[0].ratings?.[SINGLES_EVENT] ?? [];
}

describe('scale values keep every scale name segment', () => {
  it('returns scales differing only after the second dot under distinct names', () => {
    const [participantId] = withStoredParticipant((participants) => {
      participants[0].timeItems = [
        { itemType: ratingType('club.east.A'), itemValue: 1, createdAt: '2026-01-01T00:00:00.000Z' },
        { itemType: ratingType('club.east.B'), itemValue: 2, createdAt: '2026-01-01T00:00:00.000Z' },
      ];
    });

    const names = ratingsOf(participantId).map(({ scaleName }: any) => scaleName);
    expect(names.sort()).toEqual(['club.east.A', 'club.east.B']);
  });
});

describe('an undated scale item ranks as the oldest in both reads', () => {
  const dated = { itemType: ratingType(WTN), itemValue: 10, createdAt: '2026-01-01T00:00:00.000Z' };
  const undated = { itemType: ratingType(WTN), itemValue: 20 };

  const bothReads = (participantId: string) => {
    const scaleItem: any = tournamentEngine.getParticipantScaleItem({
      scaleAttributes: { scaleType: RATING, eventType: SINGLES_EVENT, scaleName: WTN },
      participantId,
    }).scaleItem;
    const fromValues = ratingsOf(participantId).find(({ scaleName }: any) => scaleName === WTN);
    return [scaleItem?.scaleValue, fromValues?.scaleValue];
  };

  it('a dated item wins over a later-stored undated legacy item', () => {
    const [participantId] = withStoredParticipant((participants) => {
      participants[0].timeItems = [dated, undated];
    });
    expect(bothReads(participantId)).toEqual([10, 10]);
  });

  it('a dated item wins over an earlier-stored undated legacy item', () => {
    const [participantId] = withStoredParticipant((participants) => {
      participants[0].timeItems = [undated, dated];
    });
    expect(bothReads(participantId)).toEqual([10, 10]);
  });

  it('with no dated item the last undated item is used by both reads', () => {
    const [participantId] = withStoredParticipant((participants) => {
      participants[0].timeItems = [{ ...undated, itemValue: 5 }, undated];
    });
    expect(bothReads(participantId)).toEqual([20, 20]);
  });
});

describe('seed value lookup', () => {
  const event: Pick<Event, 'eventId' | 'eventType' | 'category'> = {
    eventId: 'e1',
    eventType: SINGLES_EVENT,
    category: { categoryName: 'Boys 18', ageCategoryCode: 'U18' },
  };
  const seeding = (scaleName: string, itemValue: number) => ({
    itemType: `${SCALE}.${SEEDING}.${SINGLES_EVENT}.${scaleName}`,
    itemValue,
  });

  it('uses the age code scale when the category name has none', () => {
    const participant = { participantId: 'p1', timeItems: [seeding('U18', 3)] };
    expect(getSeedValue({ participant, event, drawId: 'd1' }).seedValue).toEqual(3);
  });

  it('prefers the age code scale to the event scale', () => {
    const participant = { participantId: 'p1', timeItems: [seeding('e1', 7), seeding('U18', 3)] };
    expect(getSeedValue({ participant, event, drawId: 'd1' }).seedValue).toEqual(3);
  });
});

describe('event entry hydration', () => {
  it('keeps a numeric zero seed when seeding is requested', () => {
    const participant: any = { events: {} };
    processEventEntry({
      entry: { participantId: 'p1', entryStatus: 'DIRECT_ACCEPTANCE' } as any,
      withSeeding: true,
      eventId: 'e1',
      seedValue: 0,
      ranking: 0,
      participant,
    });
    expect(participant.events.e1.ranking).toEqual(0);
    expect(participant.events.e1.seedValue).toEqual(0);
  });
});

describe('tournament persons', () => {
  it('does not merge persons that carry no personId', () => {
    let names: string[] = [];
    const participantIds = withStoredParticipant((participants) => {
      for (const participant of participants.slice(0, 2)) delete participant.person.personId;
      names = participants.slice(0, 2).map((p: any) => p.person.standardFamilyName);
    });

    const result: any = tournamentEngine.getTournamentPersons();
    expect(result.tournamentPersons.length).toEqual(4);
    for (const [index, participantId] of participantIds.slice(0, 2).entries()) {
      const row = result.tournamentPersons.find((person: any) => person.participantIds.includes(participantId));
      expect(row.participantIds).toEqual([participantId]);
      expect(row.standardFamilyName).toEqual(names[index]);
    }
  });
});

describe('ladder seating by rating', () => {
  it('a nonnumeric dynamic rating falls back to the published rating', () => {
    const { tournamentRecord: generated } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: LADDER, drawSize: 4 }],
      setState: true,
    });
    const drawId = defined(defined(generated.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].drawId;
    const [top, low, newcomer] = defined(generated.participants, 'participants').map((p: any) => p.participantId);
    for (const participantId of [top, low]) {
      const seated: any = tournamentEngine.addLadderParticipant({ participantId, addedAt: '2026-03-01', drawId });
      expect(seated.success).toEqual(true);
    }

    const { tournamentRecord } = tournamentEngine.getTournament();
    // the generated structure carries the default ladder policy, so the override goes on the structure
    const structure: any = tournamentRecord.events[0].drawDefinitions[0].structures[0];
    structure.extensions = [
      ...(structure.extensions ?? []).filter((x: any) => x.name !== 'appliedPolicies'),
      {
        name: 'appliedPolicies',
        value: {
          [POLICY_TYPE_LADDER]: { ordering: RANK, entryPlacement: BY_RATING, ratingType: ELO, dynamicRating: true },
        },
      },
    ];
    const values = { [top]: 2000, [low]: 1800, [newcomer]: 1900 };
    for (const participant of tournamentRecord.participants) {
      const value = values[participant.participantId];
      if (value === undefined) continue;
      participant.timeItems = [{ itemType: ratingType(ELO), itemValue: value }];
    }
    const newcomerRecord = tournamentRecord.participants.find((p: any) => p.participantId === newcomer);
    newcomerRecord.timeItems.push({ itemType: ratingType(`${ELO}.${DYNAMIC}`), itemValue: 'pending' });
    tournamentEngine.setState(tournamentRecord);

    const result: any = tournamentEngine.addLadderParticipant({
      participantId: newcomer,
      addedAt: '2026-03-02',
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(result.drawPosition).toEqual(2);
  });
});

describe('delta band resolution', () => {
  it('refuses two intervals with the same key', () => {
    const bands = [{ key: 'A', max: -1 }, { key: 'A', max: 1 }, { key: 'B' }];
    const result: any = tools.resolveDeltaBand(0, bands);
    expect(result.error).toEqual(INVALID_POLICY_DEFINITION);
    expect(result.band).toBeUndefined();
  });
});

describe('internal ladder rating refresh', () => {
  const setup = (seated: string[], participantIds: string[]) => {
    const structure: any = {
      structureId: 's1',
      matchUps: [],
      positionAssignments: seated.map((participantId, i) => ({ drawPosition: i + 1, participantId })),
    };
    const drawDefinition: any = {
      drawId: 'd1',
      drawType: LADDER,
      structures: [structure],
      extensions: [
        { name: 'appliedPolicies', value: { [POLICY_TYPE_LADDER]: { ordering: RATING_ORDERING, ratingType: UTR } } },
      ],
    };
    const participants = participantIds.map((participantId) => ({ participantId, participantType: INDIVIDUAL }));
    return { drawDefinition, tournamentRecord: { tournamentId: 't1', participants } as any };
  };

  it('writes nothing when a seated participant is missing from the roster', () => {
    const params = setup(['a', 'ghost'], ['a']);
    const result: any = refreshLadderRatings({
      ...params,
      ratings: { a: 10, ghost: 12 },
      refreshedAt: '2026-04-01T00:00:00.000Z',
    });
    expect(result.error).toEqual(PARTICIPANT_NOT_FOUND);
    expect(params.tournamentRecord.participants[0].timeItems ?? []).toEqual([]);
  });

  it('a repeated refresh of the same value counts no update', () => {
    const params = setup(['a'], ['a']);
    const refreshedAt = '2026-04-01T00:00:00.000Z';
    let result: any = refreshLadderRatings({ ...params, ratings: { a: 10 }, refreshedAt });
    expect(result.updated).toEqual(1);
    result = refreshLadderRatings({ ...params, ratings: { a: 10 }, refreshedAt });
    expect(result.success).toEqual(true);
    expect(result.updated).toEqual(0);
    expect(params.tournamentRecord.participants[0].timeItems.length).toEqual(1);
  });
});

describe('ladder standing with a nonnumeric dynamic rating', () => {
  it('ranks the participant by the published rating', () => {
    const { tournamentRecord: generated } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: LADDER, drawSize: 4 }],
      setState: true,
    });
    const drawId = defined(defined(generated.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].drawId;
    const [low, high] = defined(generated.participants, 'participants').map((p: any) => p.participantId);
    for (const participantId of [low, high]) {
      const seated: any = tournamentEngine.addLadderParticipant({ participantId, addedAt: '2026-03-01', drawId });
      expect(seated.success).toEqual(true);
    }

    const { tournamentRecord } = tournamentEngine.getTournament();
    // the draw carries the default ladder policy as an attribute, which outranks an extension
    const drawDefinition: any = tournamentRecord.events[0].drawDefinitions[0];
    drawDefinition.appliedPolicies = {
      ...drawDefinition.appliedPolicies,
      [POLICY_TYPE_LADDER]: { ordering: RATING_ORDERING, ratingType: ELO, dynamicRating: true },
    };
    for (const participant of tournamentRecord.participants) {
      if (participant.participantId === low) participant.timeItems = [{ itemType: ratingType(ELO), itemValue: 1700 }];
      if (participant.participantId === high) {
        participant.timeItems = [
          { itemType: ratingType(ELO), itemValue: 1900 },
          { itemType: ratingType(`${ELO}.${DYNAMIC}`), itemValue: 'pending' },
        ];
      }
    }
    tournamentEngine.setState(tournamentRecord);

    const standing: any = tournamentEngine.getLadderStanding({ drawId });
    expect(standing.map((s: any) => s.participantId)).toEqual([high, low]);
    expect(standing[0].ratingValue).toEqual(1900);
  });
});

describe('zero seeds through participant hydration', () => {
  it('keeps a zero event seed and a zero draw seed value', () => {
    const { tournamentRecord: generated } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, seedsCount: 2 }],
      setState: true,
    });
    const event: any = defined(generated.events, 'events')[0];
    const { eventId } = event;
    const { drawId } = event.drawDefinitions[0];

    const { tournamentRecord } = tournamentEngine.getTournament();
    const mainStructure: any = tournamentRecord.events[0].drawDefinitions[0].structures[0];
    const seedAssignment = mainStructure.seedAssignments.find((s: any) => s.participantId);
    seedAssignment.seedValue = 0;
    const seededId = seedAssignment.participantId;
    const unseededId = tournamentRecord.events[0].entries
      .map((e: any) => e.participantId)
      .find((id: string) => !mainStructure.seedAssignments.some((s: any) => s.participantId === id));
    const unseeded = tournamentRecord.participants.find((p: any) => p.participantId === unseededId);
    unseeded.timeItems = [{ itemType: `${SCALE}.${SEEDING}.${SINGLES_EVENT}.${eventId}`, itemValue: 0 }];
    tournamentEngine.setState(tournamentRecord);

    const { participants } = tournamentEngine.getParticipants({
      withSeeding: true,
      withEvents: true,
      withDraws: true,
    });
    const byId = (id: string) => participants.find((p: any) => p.participantId === id);

    const eventEntry = byId(unseededId).events.find((e: any) => e.eventId === eventId);
    expect(eventEntry.seedValue).toEqual(0);

    const drawEntry = byId(seededId).draws.find((d: any) => d.drawId === drawId);
    expect(drawEntry.seedValue).toEqual(0);
  });
});

describe('scale item accessor values', () => {
  it('returns an accessor value of 0 as 0', () => {
    const [participantId] = withStoredParticipant((participants) => {
      participants[0].timeItems = [
        { itemType: ratingType(WTN), itemValue: { wtnRating: 0, confidence: 50 }, createdAt: '2026-01-01' },
      ];
    });
    const result: any = tournamentEngine.getParticipantScaleItem({
      scaleAttributes: { scaleType: RATING, eventType: SINGLES_EVENT, scaleName: WTN, accessor: 'wtnRating' },
      participantId,
    });
    expect(result.scaleItem.scaleValue).toEqual(0);
  });
});
