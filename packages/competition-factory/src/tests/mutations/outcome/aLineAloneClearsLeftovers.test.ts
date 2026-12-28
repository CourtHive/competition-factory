import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { BYE, COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'draw';

const duals = (record: any): any[] => record.events[0].drawDefinitions[0].structures[0].matchUps;
const stored = (matchUpId: string) =>
  duals(tournamentEngine.getTournament().tournamentRecord).find((matchUp) => matchUp.matchUpId === matchUpId);

it('a line result left in a team match beside a BYE goes when a line of another match is entered', () => {
  const generated: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: SINGLE_ELIMINATION, participantsCount: 7, eventType: TEAM, drawSize: 8, drawId }],
  });
  expect(generated.error).toBeUndefined();
  const { tournamentRecord } = generated;
  const beside = duals(tournamentRecord).find((matchUp) => matchUp.matchUpStatus === BYE);
  const other = duals(tournamentRecord).find((matchUp) => matchUp.roundNumber === 1 && matchUp.matchUpStatus !== BYE);
  Object.assign(beside.tieMatchUps[0], { matchUpStatus: COMPLETED, winningSide: 1 });
  tournamentEngine.setState(tournamentRecord);
  const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
  tournamentEngine.attachPolicies({ policyDefinitions });

  const result = tournamentEngine.setMatchUpStatus({
    outcome: { winningSide: 1, matchUpStatus: COMPLETED },
    matchUpId: other.tieMatchUps[0].matchUpId,
    drawId,
  });
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);

  expect(stored(other.matchUpId).tieMatchUps[0].winningSide).toEqual(1);
  const cleaned = stored(beside.matchUpId);
  expect(cleaned.matchUpStatus).toEqual(BYE);
  expect(cleaned.tieMatchUps[0].winningSide).toBeUndefined();
  expect(cleaned.tieMatchUps[0].matchUpStatus).toEqual(TO_BE_PLAYED);
});
