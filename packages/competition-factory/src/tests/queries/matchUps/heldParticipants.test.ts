import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { describe, expect, it } from 'vitest';

// constants
import { FEED_IN_CHAMPIONSHIP, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { DOUBLES, TEAM } from '@Constants/eventConstants';

/**
 * `allTournamentMatchUps({ returnParticipants: true })` returns the hydrated participants the read used; passed back as
 * `participants`, a later read hydrates its matchUps from them instead of hydrating every participant again. A list
 * that is not a hydrated copy of the record's participants, in the record's order, is not used.
 */

function seed() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 16 },
      { drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP },
      { drawSize: 8, drawType: ROUND_ROBIN },
      { drawSize: 8, eventType: DOUBLES },
      { drawSize: 4, eventType: TEAM },
    ],
    completeAllMatchUps: true,
    setState: true,
  });
  const result: any = tournamentEngine.allTournamentMatchUps({ inContext: true, returnParticipants: true });
  expect(result.participants?.length).toBeGreaterThan(0);
  return { matchUps: result.matchUps as any[], participants: result.participants as any[] };
}

/**
 * The returned list with one participant renamed in place (the edit the caller that holds a list must drop it for): a
 * read that used the list shows the name, one that hydrated its own cannot.
 */
function probe(participants: any[], participantId: string) {
  const target = participants.find((participant: any) => participant.participantId === participantId);
  target.participantName = 'HELD';
  return participants;
}

const sideNames = (matchUps: any[], participantId: string) =>
  matchUps
    .flatMap((matchUp) => matchUp.sides ?? [])
    .filter((side: any) => side.participantId === participantId)
    .map((side: any) => side.participant?.participantName);

describe('allTournamentMatchUps: participants the caller holds', () => {
  it('a read from the returned participants equals a read that hydrates its own, whole and filtered', () => {
    const { matchUps, participants } = seed();
    let result: any = tournamentEngine.allTournamentMatchUps({ inContext: true, participants });
    expect(result.matchUps).toEqual(matchUps);

    const drawIds = [...new Set(matchUps.map((matchUp) => matchUp.drawId))];
    for (const drawId of drawIds) {
      const hydrated = tournamentEngine.allTournamentMatchUps({
        inContext: true,
        matchUpFilters: { drawIds: [drawId] },
      });
      result = tournamentEngine.allTournamentMatchUps({
        matchUpFilters: { drawIds: [drawId] },
        inContext: true,
        participants,
      });
      expect(result.matchUps.length).toBeGreaterThan(0);
      expect(result.matchUps).toEqual(hydrated.matchUps);
    }

    const matchUpIds = matchUps.filter((matchUp) => matchUp.collectionId).map((matchUp) => matchUp.matchUpId);
    expect(matchUpIds.length).toBeGreaterThan(0);
    const hydrated = tournamentEngine.allTournamentMatchUps({ inContext: true, matchUpFilters: { matchUpIds } });
    result = tournamentEngine.allTournamentMatchUps({ inContext: true, matchUpFilters: { matchUpIds }, participants });
    expect(result.matchUps).toEqual(hydrated.matchUps);
  });

  it('uses the list it is given: a renamed participant shows on its sides', () => {
    const { matchUps, participants } = seed();
    const participantId = matchUps.find((matchUp) => matchUp.sides?.[0]?.participantId).sides[0].participantId;
    const result: any = tournamentEngine.allTournamentMatchUps({
      participants: probe(participants, participantId),
      inContext: true,
    });
    const names = sideNames(result.matchUps, participantId);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name === 'HELD')).toBe(true);
  });

  it('hydrates its own for a list that is not every participant of the record, as a hydrated copy, in order', () => {
    const { matchUps, participants } = seed();
    const participantId = matchUps.find((matchUp) => matchUp.sides?.[0]?.participantId).sides[0].participantId;
    const held = probe(participants, participantId);
    const record: any = tournamentEngine.getTournament().tournamentRecord;

    // lists the read did not return: a copy of the returned list, a part of it, the record's participants (which are
    // not hydrated: no groupings)
    const otherLists = {
      copy: makeDeepCopy(held, false, true),
      missingOne: held.slice(1),
      stored: record.participants,
    };
    for (const [label, list] of Object.entries(otherLists)) {
      const result: any = tournamentEngine.allTournamentMatchUps({ inContext: true, participants: list });
      expect(result.matchUps, label).toEqual(matchUps);
    }

    // the returned list, out of the record's order
    held.reverse();
    const reordered: any = tournamentEngine.allTournamentMatchUps({ inContext: true, participants: held });
    expect(sideNames(reordered.matchUps, participantId).includes('HELD')).toBe(false);
    held.reverse();

    // a profile changes what hydration builds
    const profiled: any = tournamentEngine.allTournamentMatchUps({
      participantsProfile: { withIOC: true },
      participants: held,
      inContext: true,
    });
    expect(sideNames(profiled.matchUps, participantId).includes('HELD')).toBe(false);

    // a participant added since the list was read
    const added = tournamentEngine.addParticipants({
      participants: [
        {
          participantId: 'added-participant',
          participantType: 'INDIVIDUAL',
          participantRole: 'COMPETITOR',
          person: { standardFamilyName: 'Added', standardGivenName: 'Late' },
        },
      ],
    } as any);
    expect(added.success).toBe(true);
    const afterAdd: any = tournamentEngine.allTournamentMatchUps({ inContext: true, participants: held });
    expect(sideNames(afterAdd.matchUps, participantId).includes('HELD')).toBe(false);
  });

  it('returns participants only when asked, and only in context', () => {
    seed();
    let result: any = tournamentEngine.allTournamentMatchUps({ inContext: true });
    expect(result.participants).toBeUndefined();
    result = tournamentEngine.allTournamentMatchUps({ inContext: false, returnParticipants: true });
    expect(result.participants).toBeUndefined();
  });
});
