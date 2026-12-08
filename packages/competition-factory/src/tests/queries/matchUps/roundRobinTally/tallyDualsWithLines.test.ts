/**
 * A TEAM round robin is tallied by its duals: a dual's lines are counted through it, so lines handed in beside their
 * dual change nothing.
 */
import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

import tournamentRecord from './dominantDuo.codes.json';

it('tallies duals with their lines as the duals alone', () => {
  const result = tournamentEngine.setState(tournamentRecord);
  expect(result.success).toEqual(true);

  const groupId = tournamentRecord.events[0].drawDefinitions[0].structures[0].structures[0].structureId;
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
  const duals = matchUps.filter((matchUp: any) => matchUp.structureId === groupId && !matchUp.matchUpTieId);
  const lines = duals.flatMap((dual: any) => dual.tieMatchUps ?? []);
  expect(duals.length).toBeGreaterThan(0);
  expect(lines.length).toBeGreaterThan(0);

  const dualsOnly = tallyParticipantResults({ matchUps: duals });
  expect(dualsOnly.error).toBeUndefined();
  const withLines = tallyParticipantResults({ matchUps: [...duals, ...lines] });
  expect(withLines.error).toBeUndefined();
  expect(withLines.participantResults).toEqual(dualsOnly.participantResults);
});
