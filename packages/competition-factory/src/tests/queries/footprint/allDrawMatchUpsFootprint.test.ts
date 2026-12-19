import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { reduceRecordToFootprint } from '@Query/footprint/reduceRecordToFootprint';
import { getQueryFootprint } from '@Query/footprint/getQueryFootprint';
import { afterEach, describe, expect, it } from 'vitest';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { FOOTPRINT_NOT_LOADED } from '@Constants/errorConditionConstants';
import type { RecordFootprint } from '@Query/footprint/collectFootprints';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { WTN } from '@Constants/ratingConstants';
import type { Tournament } from '@Types/tournamentTypes';

/**
 * `allDrawMatchUps` (the draw flatten a server's read model runs after each mutation) on its declared footprint: the
 * shell, the one draw, and every participant. Each call runs on the whole record and on the record reduced to the
 * footprint and MARKED with it, so the engine's guard must accept it, and the two results must be equal.
 */

const START_DATE = '2026-06-01';

afterEach(() => {
  setClock();
});

function fixture(): Tournament {
  setClock('2026-06-02T10:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: 'V1', courtsCount: 4, idPrefix: 'court' }],
    participantsProfile: { participantsCount: 64, scaledParticipantsCount: 64, category: { ratingType: WTN } },
    eventProfiles: [
      {
        eventId: 'E1',
        eventType: SINGLES,
        category: { ratingType: WTN },
        drawProfiles: [
          { drawId: 'D1', drawSize: 8, completionGoal: 4 },
          { drawId: 'D2', drawSize: 8 },
        ],
      },
      { eventId: 'E2', eventType: DOUBLES, drawProfiles: [{ drawId: 'D3', drawSize: 4, completionGoal: 1 }] },
      { eventId: 'E3', eventType: TEAM, drawProfiles: [{ drawId: 'D4', drawSize: 4 }] },
      { eventId: 'E4', eventType: SINGLES, drawProfiles: [{ drawId: 'D5', drawSize: 8, drawType: ROUND_ROBIN }] },
    ],
    schedulingProfile: [
      {
        scheduleDate: START_DATE,
        venues: [{ venueId: 'V1', rounds: [{ drawId: 'D1', winnerFinishingPositionRange: '1-4' }] }],
      },
    ],
    autoSchedule: true,
    endDate: '2026-06-07',
    startDate: START_DATE,
    setState: true,
    nonRandom: 1,
  });
  let result: any = generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'D4' });
  expect(result.success).toEqual(true);
  // a GROUP holding one of D1's players: the player's groupings, and groupInfo, read it
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { drawIds: ['D1'] } });
  const player = matchUps.find((m: any) => m.sides?.[0]?.participantId).sides[0].participantId;
  result = tournamentEngine.createGroupParticipant({ individualParticipantIds: [player], groupName: 'Club' });
  expect(result.success).toEqual(true);
  return tournamentEngine.getTournament().tournamentRecord;
}

function run(record: Tournament, params: any, footprint?: RecordFootprint) {
  setClock('2026-06-02T10:00:00.000Z');
  tournamentEngine.reset();
  tournamentEngine.setState(structuredClone(record));
  if (footprint) expect(tournamentEngine.loadedFootprint(footprint).success).toBe(true);
  const result: any = tournamentEngine.allDrawMatchUps(params);
  setClock();
  return result;
}

describe('allDrawMatchUps footprint: its draw and every participant', () => {
  const record = fixture();

  const variants: [string, any][] = [
    ['in context', { inContext: true }],
    ['stored matchUps', {}],
    ['in context, next matchUps', { inContext: true, nextMatchUps: true }],
    ['in context, recovery times', { inContext: true, afterRecoveryTimes: true }],
    [
      'in context, scale values and nationality',
      { inContext: true, participantsProfile: { withScaleValues: true, withIOC: true, withISO2: true } },
    ],
    ['in context, participant map', { inContext: true, useParticipantMap: true }],
    ['in context, publish state', { inContext: true, usePublishState: true }],
    [
      'in context, context profile',
      { inContext: true, contextProfile: { withCompetitiveness: true, withScaleValues: true } },
    ],
    ['in context, filtered', { inContext: true, matchUpFilters: { roundNumbers: [1] } }],
  ];
  const cases = ['D1', 'D3', 'D4', 'D5'].flatMap((drawId) =>
    variants.map(([name, params]) => [`${drawId}, ${name}`, { ...params, drawId }] as const),
  );

  it.each(cases)('%s: equal on its footprint', (_name, params) => {
    const footprint = getQueryFootprint({ methods: [{ method: 'allDrawMatchUps', params }] });
    expect(footprint.shards).toEqual(['shell', 'draw', 'participants']);
    const partial = reduceRecordToFootprint({ tournamentRecord: record, footprint });
    expect(partial.events?.flatMap((event) => event.drawDefinitions ?? []).map(({ drawId }) => drawId)).toEqual([
      params.drawId,
    ]);

    const whole = run(record, params);
    expect(whole.error).toBeUndefined();
    expect(whole.matchUps.length).toBeGreaterThan(0);
    expect(run(partial, params, footprint)).toEqual(whole);
  });

  it('the fixture reaches what the declaration is about: hydrated sides, groupings and scheduled courts', () => {
    const { matchUps, groupInfo } = run(record, { drawId: 'D1', inContext: true });
    expect(matchUps.some((m: any) => m.sides?.some((side: any) => side.participant?.groups?.length))).toBe(true);
    expect(matchUps.some((m: any) => m.schedule?.venueId)).toBe(true);
    expect(Object.keys(groupInfo ?? {}).length).toBeGreaterThan(0);
  });

  it("on the draw's own participants: refused when marked, and its groupInfo is wrong when not", () => {
    const params = { drawId: 'D1', inContext: true };
    const declared = getQueryFootprint({ methods: [{ method: 'allDrawMatchUps', params }] });
    const narrower = { ...declared, shards: ['shell', 'draw', 'drawParticipants'] } as RecordFootprint;
    const partial = reduceRecordToFootprint({ tournamentRecord: record, footprint: narrower });

    const marked = run(partial, params, narrower);
    expect(marked.error).toEqual(FOOTPRINT_NOT_LOADED);
    expect(marked.context.missing).toEqual(['participants']);

    // the guard is not what makes every participant necessary: unmarked, the teams none of D1's players is on are
    // missing from groupInfo
    const whole = run(record, params);
    const unmarked = run(partial, params);
    expect(unmarked.error).toBeUndefined();
    const teams = (result: any) => Object.keys(result.groupInfo ?? {}).sort();
    expect(teams(whole).length).toBeGreaterThan(teams(unmarked).length);
  });

  it('without its draw: refused when marked', () => {
    const params = { drawId: 'D1', inContext: true };
    const other = getQueryFootprint({ methods: [{ method: 'allDrawMatchUps', params: { drawId: 'D2' } }] });
    const result = run(reduceRecordToFootprint({ tournamentRecord: record, footprint: other }), params, other);
    expect(result.error).toEqual(FOOTPRINT_NOT_LOADED);
    expect(result.context.missing).toEqual(['draw']);
  });
});
