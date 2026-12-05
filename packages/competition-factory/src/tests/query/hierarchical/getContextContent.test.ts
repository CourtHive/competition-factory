import { POLICY_TYPE_COMPETITIVE_BANDS } from '@Constants/policyConstants';
import { defined } from '@Tests/helpers/defined';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

describe('getContextContent', () => {
  it('returns empty policies when no contextProfile', () => {
    const result = getContextContent({});

    expect(result).toEqual({ policies: {} });
  });

  it('returns empty policies when contextProfile has no withCompetitiveness', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const result = getContextContent({
      tournamentRecord,
      contextProfile: {},
    });

    expect(result).toEqual({ policies: {} });
  });

  it('carries no attached or default bands policy when withCompetitiveness is true', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const result = getContextContent({
      tournamentRecord,
      contextProfile: { withCompetitiveness: true },
    });

    // attached policies and the default resolve per matchUp, where it sits, not here
    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });

  it('uses policyDefinitions when provided', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const customPolicy = {
      [POLICY_TYPE_COMPETITIVE_BANDS]: {
        profileBands: { DECISIVE: 10, ROUTINE: 40 },
      },
    };

    const result = getContextContent({
      tournamentRecord,
      policyDefinitions: customPolicy,
      contextProfile: { withCompetitiveness: true },
    });

    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toEqual(customPolicy[POLICY_TYPE_COMPETITIVE_BANDS]);
  });

  it('does not resolve the tournament policy when policyDefinitions are not provided', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const result = getContextContent({
      tournamentRecord,
      contextProfile: { withCompetitiveness: true },
    });

    // attached policies and the default resolve per matchUp, where it sits, not here
    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });

  it('handles drawDefinition parameter', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const result = getContextContent({
      tournamentRecord,
      drawDefinition: defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0],
      contextProfile: { withCompetitiveness: true },
    });

    // attached policies and the default resolve per matchUp, where it sits, not here
    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });

  it('handles event parameter', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const result = getContextContent({
      tournamentRecord,
      event: defined(tournamentRecord.events, 'events')[0],
      contextProfile: { withCompetitiveness: true },
    });

    // attached policies and the default resolve per matchUp, where it sits, not here
    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });

  it('handles all parameters together', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
    });

    const result = getContextContent({
      tournamentRecord,
      drawDefinition: defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0],
      event: defined(tournamentRecord.events, 'events')[0],
      contextProfile: { withCompetitiveness: true },
    });

    // attached policies and the default resolve per matchUp, where it sits, not here
    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });

  it('handles missing tournamentRecord', () => {
    const result = getContextContent({
      contextProfile: { withCompetitiveness: true },
    });

    // attached policies and the default resolve per matchUp, where it sits, not here
    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });

  it('handles null contextProfile', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const result = getContextContent({
      tournamentRecord,
      contextProfile: null,
    });

    expect(result).toEqual({ policies: {} });
  });

  it('handles undefined contextProfile', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const result = getContextContent({
      tournamentRecord,
      contextProfile: undefined,
    });

    expect(result).toEqual({ policies: {} });
  });

  it('only adds competitive bands when specifically requested', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();

    const result = getContextContent({
      tournamentRecord,
      contextProfile: {
        withCompetitiveness: false,
        // Some other profile option
        someOtherOption: true,
      } as any,
    });

    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });

  it('does not add the default policy when no policies are passed', () => {
    // Create tournament with no policies
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord();
    delete tournamentRecord.policyDefinitions;

    const result = getContextContent({
      tournamentRecord,
      contextProfile: { withCompetitiveness: true },
    });

    // attached policies and the default resolve per matchUp, where it sits, not here
    expect(result.policies[POLICY_TYPE_COMPETITIVE_BANDS]).toBeUndefined();
  });
});
