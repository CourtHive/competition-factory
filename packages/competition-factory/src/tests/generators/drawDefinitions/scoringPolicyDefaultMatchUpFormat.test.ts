import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, describe } from 'vitest';

// constants and fixtures
import { UNRECOGNIZED_MATCHUP_FORMAT } from '@Constants/errorConditionConstants';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';

// a scoring policy's `defaultMatchUpFormat` is the format a generated draw takes when neither the call nor the event
// names one: the policy passed with the call, else the one attached to the event, else the tournament's
const SHORT_SET = 'SET1-S:4/TB7';
const PRO_SET = 'SET1-S:8/TB7';
const TIMED = 'T20';

const scoring = (defaultMatchUpFormat) => ({ [POLICY_TYPE_SCORING]: { defaultMatchUpFormat } });

function setUp() {
  const {
    eventIds: [eventId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({ eventProfiles: [{ participantsProfile: { participantsCount: 8 } }] });
  tournamentEngine.setState(tournamentRecord);
  return { eventId };
}

function drawFormat(eventId, params = {}) {
  const result = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 8, ...params });
  expect(result.success).toEqual(true);
  return result.drawDefinition.matchUpFormat;
}

describe('scoring policy defaultMatchUpFormat in draw generation', () => {
  it('uses the built-in standard when no scoring policy names a default', () => {
    const { eventId } = setUp();
    expect(drawFormat(eventId)).toEqual(FORMAT_STANDARD);
  });

  it("uses the tournament's attached scoring policy default", () => {
    const { eventId } = setUp();
    expect(tournamentEngine.attachPolicies({ policyDefinitions: scoring(SHORT_SET) }).success).toEqual(true);
    expect(drawFormat(eventId)).toEqual(SHORT_SET);
  });

  it("the event's attached scoring policy outranks the tournament's", () => {
    const { eventId } = setUp();
    tournamentEngine.attachPolicies({ policyDefinitions: scoring(SHORT_SET) });
    expect(tournamentEngine.attachPolicies({ policyDefinitions: scoring(PRO_SET), eventId }).success).toEqual(true);
    expect(drawFormat(eventId)).toEqual(PRO_SET);
  });

  it('a scoring policy passed with the call outranks attached ones', () => {
    const { eventId } = setUp();
    tournamentEngine.attachPolicies({ policyDefinitions: scoring(SHORT_SET) });
    tournamentEngine.attachPolicies({ policyDefinitions: scoring(PRO_SET), eventId });
    expect(drawFormat(eventId, { policyDefinitions: scoring(TIMED) })).toEqual(TIMED);
  });

  it('an explicit matchUpFormat outranks every policy default', () => {
    const { eventId } = setUp();
    tournamentEngine.attachPolicies({ policyDefinitions: scoring(SHORT_SET) });
    const matchUpFormat = 'SET3-S:4/TB7';
    expect(drawFormat(eventId, { matchUpFormat, policyDefinitions: scoring(TIMED) })).toEqual(matchUpFormat);
  });

  it("an event's matchUpFormat outranks the policy default: the draw inherits it", () => {
    const { eventId } = setUp();
    tournamentEngine.attachPolicies({ policyDefinitions: scoring(SHORT_SET) });
    const matchUpFormat = 'SET3-S:4/TB7';
    expect(tournamentEngine.setMatchUpFormat({ eventId, matchUpFormat }).success).toEqual(true);
    const result = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 8 });
    expect(result.success).toEqual(true);
    expect(result.drawDefinition.matchUpFormat).toBeUndefined();
    tournamentEngine.addDrawDefinition({ eventId, drawDefinition: result.drawDefinition });
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    expect(matchUps.length).toBeGreaterThan(0);
    expect(matchUps.every((m) => m.matchUpFormat === matchUpFormat)).toEqual(true);
  });

  it('an attached draw plays every matchUp, playoff structures included, to the policy default', () => {
    const { eventId } = setUp();
    tournamentEngine.attachPolicies({ policyDefinitions: scoring(SHORT_SET) });
    const result = tournamentEngine.generateDrawDefinition({
      withPlayoffs: { roundProfiles: [{ 2: 1 }] },
      drawSize: 8,
      eventId,
    });
    expect(result.success).toEqual(true);
    expect(result.drawDefinition.structures.length).toBeGreaterThan(1);
    expect(tournamentEngine.addDrawDefinition({ eventId, drawDefinition: result.drawDefinition }).success).toEqual(
      true,
    );
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    expect(new Set(matchUps.map(({ structureId }) => structureId)).size).toBeGreaterThan(1);
    expect(matchUps.every((m) => m.matchUpFormat === SHORT_SET)).toEqual(true);
  });

  it('a malformed policy default is refused, never applied, and the record is unchanged', () => {
    const { eventId } = setUp();
    tournamentEngine.attachPolicies({ policyDefinitions: scoring('NOT-A-FORMAT') });
    const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const result = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 8 });
    expect(result.error).toEqual(UNRECOGNIZED_MATCHUP_FORMAT);
    expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
  });

  it('mock draws take the policy default too: drawProfiles and eventProfiles alike', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ drawProfiles: [{ drawSize: 4 }] }],
      drawProfiles: [{ drawSize: 4 }, { drawSize: 4, policyDefinitions: scoring(PRO_SET) }],
      policyDefinitions: scoring(SHORT_SET),
      completeAllMatchUps: true,
    });
    const formats = (tournamentRecord.events ?? []).map((event) => event.drawDefinitions?.[0]?.matchUpFormat);
    expect(formats.sort()).toEqual([PRO_SET, SHORT_SET, SHORT_SET].sort());

    tournamentEngine.setState(tournamentRecord);
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    expect(matchUps.every(({ winningSide }) => winningSide)).toEqual(true);
  });
});
