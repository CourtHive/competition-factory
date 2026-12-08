/**
 * `individualParticipants: true` in a participant privacy template: each individual of a pair is emitted
 * filtered by the template that applies to the pair itself. It exposes no more than the pair's template
 * allows (contacts and addresses stay hidden), and no less (names are emitted, not `{}`).
 * A list names the attributes each individual shows, each filtered by the pair's template where it holds one.
 * An object sub-template keeps governing the individuals on its own.
 */

import { generatePrivacyFixture, DOUBLES_DRAW_ID } from '@Tests/testHarness/privacyFixture';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_PARTICIPANT } from '@Constants/policyConstants';
import { PAIR } from '@Constants/participantConstants';

const pairTemplate = {
  participantId: true,
  participantName: true,
  participantType: true,
  individualParticipantIds: true,
  contacts: false,
  person: { standardFamilyName: true, standardGivenName: true, addresses: false, contacts: false },
};

const policyWith = (individualParticipants: unknown) => ({
  [POLICY_TYPE_PARTICIPANT]: { participant: { ...pairTemplate, individualParticipants } },
});

// exactly what the pair's own template allows an individual to show
const expectAllowedOnly = (individual: any) => {
  expect(Object.keys(individual).sort((a, b) => a.localeCompare(b, 'en'))).toEqual(
    ['participantId', 'participantName', 'participantType', 'person'].sort((a, b) => a.localeCompare(b, 'en')),
  );
  expect(individual.participantName).toBeTruthy();
  expect(Object.keys(individual.person).sort((a, b) => a.localeCompare(b, 'en'))).toEqual([
    'standardFamilyName',
    'standardGivenName',
  ]);
  expect(individual.contacts).toBeUndefined();
  expect(individual.person.addresses).toBeUndefined();
};

const doublesSides = (policyDefinitions: any) => {
  const { matchUps } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { drawIds: [DOUBLES_DRAW_ID] },
    policyDefinitions,
  });
  return matchUps.flatMap((matchUp: any) => matchUp.sides ?? []).filter((side: any) => side.participant);
};

describe('privacy: individualParticipants as true or a list', () => {
  it('the fixture holds the hidden attributes, so their absence is not vacuous', () => {
    generatePrivacyFixture();
    const { participants } = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [PAIR] } });
    const individualIds = participants.flatMap((pair: any) => pair.individualParticipantIds);
    const { participants: individuals } = tournamentEngine.getParticipants({
      participantFilters: { participantIds: individualIds },
    });
    expect(individuals.length).toBeGreaterThan(0);
    for (const individual of individuals) {
      expect(individual.contacts?.length).toBeGreaterThan(0);
      expect(individual.person.addresses?.length).toBeGreaterThan(0);
    }
  });

  it('matchUp sides: each individual shows what the pair template allows, never more', () => {
    generatePrivacyFixture();
    const sides = doublesSides(policyWith(true));
    expect(sides.length).toBeGreaterThan(0);
    for (const side of sides) {
      expect(side.participant.individualParticipants).toHaveLength(2);
      side.participant.individualParticipants.forEach(expectAllowedOnly);
    }
  });

  it('getParticipants: each individual of a pair shows what the pair template allows, never more', () => {
    generatePrivacyFixture();
    const { participants } = tournamentEngine.getParticipants({
      participantFilters: { participantTypes: [PAIR] },
      policyDefinitions: policyWith(true),
      withIndividualParticipants: true,
    });
    expect(participants.length).toBeGreaterThan(0);
    for (const pair of participants) {
      expect(pair.individualParticipants).toHaveLength(2);
      pair.individualParticipants.forEach(expectAllowedOnly);
    }
  });

  it('a list names the attributes of each individual, each filtered by the pair template', () => {
    generatePrivacyFixture();
    const policy = policyWith(['participantId', 'participantName', 'person']);
    const expectListed = (individual: any) => {
      expect(Object.keys(individual).sort((a, b) => a.localeCompare(b, 'en'))).toEqual([
        'participantId',
        'participantName',
        'person',
      ]);
      expect(individual.participantName).toBeTruthy();
      expect(Object.keys(individual.person).sort((a, b) => a.localeCompare(b, 'en'))).toEqual([
        'standardFamilyName',
        'standardGivenName',
      ]);
    };

    const sides = doublesSides(policy);
    expect(sides.length).toBeGreaterThan(0);
    for (const side of sides) {
      expect(side.participant.individualParticipants).toHaveLength(2);
      side.participant.individualParticipants.forEach(expectListed);
    }

    const { participants } = tournamentEngine.getParticipants({
      participantFilters: { participantTypes: [PAIR] },
      policyDefinitions: policy,
      withIndividualParticipants: true,
    });
    expect(participants.length).toBeGreaterThan(0);
    for (const pair of participants) {
      expect(pair.individualParticipants).toHaveLength(2);
      pair.individualParticipants.forEach(expectListed);
    }
  });

  it('a listed attribute the pair template denies is not emitted', () => {
    generatePrivacyFixture();
    const policy = policyWith(['participantId', 'contacts']);
    const sides = doublesSides(policy);
    expect(sides.length).toBeGreaterThan(0);
    for (const side of sides) {
      expect(side.participant.individualParticipants).toHaveLength(2);
      for (const individual of side.participant.individualParticipants) {
        expect(Object.keys(individual)).toEqual(['participantId']);
      }
    }
  });

  it('an object sub-template is unchanged: it alone governs the individuals', () => {
    generatePrivacyFixture();
    const sides = doublesSides(policyWith({ participantId: true }));
    expect(sides.length).toBeGreaterThan(0);
    for (const side of sides) {
      expect(side.participant.individualParticipants).toHaveLength(2);
      for (const individual of side.participant.individualParticipants) {
        expect(Object.keys(individual)).toEqual(['participantId']);
      }
    }
  });
});
