import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

/**
 * A policy attached to the tournament (here round naming) applies to every read of its matchUps. Before, a tournament
 * read resolved the tournament's policies and passed them down, but a draw or an event read called on its own did
 * not: CFS's incremental projection, which reads one draw, named rounds differently from a full rebuild.
 */

const roundNaming = (policyName: string, roundNamingMap: Record<number, string>) => ({
  roundNaming: { policyName, roundNamingMap },
});
const names = (matchUps: any[] = []) => [...new Set(matchUps.map((matchUp) => matchUp.roundName))].sort();

function seed() {
  const {
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 16 }], setState: true });
  return { drawId, eventId };
}

describe('tournament policies apply to every matchUp read', () => {
  it('draw, event and tournament reads name rounds by the tournament policy', () => {
    const { drawId, eventId } = seed();
    const attached: any = tournamentEngine.attachPolicies({
      policyDefinitions: roundNaming('Custom', { 1: 'Final', 2: 'Semis', 4: 'Quarters', 8: 'Opening' }),
    });
    expect(attached.success).toEqual(true);
    const expected = ['Final', 'Opening', 'Quarters', 'Semis'];

    expect(names(tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps)).toEqual(expected);
    expect(names(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps)).toEqual(expected);
    expect(names(tournamentEngine.allEventMatchUps({ eventId, inContext: true }).matchUps)).toEqual(expected);
    const grouped: any = tournamentEngine.drawMatchUps({ drawId, inContext: true });
    expect(names([...(grouped.upcomingMatchUps ?? []), ...(grouped.pendingMatchUps ?? [])])).toEqual(expected);
  });

  it("a draw's own policy still wins over the tournament's, and explicit policyDefinitions over both", () => {
    const { drawId } = seed();
    tournamentEngine.attachPolicies({ policyDefinitions: roundNaming('Tournament', { 1: 'T-Final' }) });
    tournamentEngine.attachPolicies({ policyDefinitions: roundNaming('Draw', { 1: 'D-Final' }), drawId });
    const final = (matchUps: any[] = []) => matchUps.find((matchUp) => matchUp.roundNumber === 4)?.roundName;

    expect(final(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps)).toEqual('D-Final');
    expect(final(tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps)).toEqual('D-Final');
    const explicit = tournamentEngine.allDrawMatchUps({
      policyDefinitions: roundNaming('Explicit', { 1: 'X-Final' }),
      inContext: true,
      drawId,
    }).matchUps;
    expect(final(explicit)).toEqual('X-Final');
  });
});
