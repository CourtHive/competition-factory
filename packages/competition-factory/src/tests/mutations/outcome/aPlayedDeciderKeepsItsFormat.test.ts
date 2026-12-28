import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { DEAD_RUBBER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'played-decider';
const tieFormat = {
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpCount: 3,
      matchUpValue: 1,
      matchUpFormat: FORMAT_STANDARD,
    },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.collectionId);
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId }).success).toBe(true);

it('a Decider called off after its lines were played keeps their score and the format they were played in', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, drawType: DOUBLE_ELIMINATION, drawId, eventType: TEAM, tieFormat } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const decider = () => defined(duals().find((m) => m.structureName === 'Decider'));
  // the winner of the Main draw loses its last match, so that the Decider is played
  for (let ready; (ready = duals().find((m) => m.readyToScore && !m.winningSide && m.structureName !== 'Decider'));) {
    const last = ready.sides?.some((side) =>
      duals().some(
        (m) =>
          m.structureName === 'Backdraw' &&
          m.winningSide &&
          m.sides?.[m.winningSide - 1].participantId === side.participantId,
      ),
    );
    const fromBackdraw = ready.sides?.findIndex((side) =>
      duals().some(
        (m) => m.structureName === 'Backdraw' && m.sides?.some((s) => s.participantId === side.participantId),
      ),
    );
    const winningSide = last && ready.structureName === 'Main' ? (((fromBackdraw ?? 0) + 1) as 1 | 2) : 1;
    enter(ready.matchUpId, { winningSide });
  }
  const { outcome } = mocks.generateOutcomeFromScoreString({
    matchUpFormat: FORMAT_STANDARD,
    scoreString: '6-1 6-1',
    winningSide: 1,
  });
  for (const line of decider().tieMatchUps?.slice(0, 2) ?? []) enter(line.matchUpId, outcome);
  expect(decider().winningSide).toBe(1);
  const stored = () => {
    const { structures } = defined(engine.getEvent({ drawId }).drawDefinition);
    const { matchUps } = defined(structures?.find((s) => s.structureName === 'Decider'));
    return defined(matchUps?.[0]);
  };
  const played = stored().tieFormat;
  expect(played).toBeDefined();

  enter(decider().matchUpId, { matchUpStatus: DEAD_RUBBER });
  expect(decider().matchUpStatus).toBe(DEAD_RUBBER);
  expect(decider().score?.scoreStringSide1).toBe('2-0');
  expect(stored().tieFormat).toEqual(played);
});
