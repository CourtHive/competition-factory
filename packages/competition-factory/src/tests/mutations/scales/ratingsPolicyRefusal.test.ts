import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import scaleEngine from '@Engines/scaleEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_RATINGS } from '@Constants/policyConstants';

function setup() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 2, outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-4 6-4', winningSide: 1 }] },
    ],
    setState: true,
  });
  const matchUpIds = tournamentEngine.allTournamentMatchUps().matchUps.map(({ matchUpId }) => matchUpId);
  return { matchUpIds };
}

const record = () => structuredClone(tournamentEngine.getTournament().tournamentRecord);

describe('generateDynamicRatings refuses a ratingsPolicy it cannot rate by', () => {
  it.each([[{}], ['ELO_DEFAULT'], [{ expectation: { rule: 'LOGISTIC' } }]])(
    'refuses %j with INVALID_VALUES and writes nothing',
    (ratingsPolicy) => {
      const { matchUpIds } = setup();
      const before = record();
      const result: any = scaleEngine.generateDynamicRatings({
        updateParticipantRatings: true,
        ratingsPolicy,
        matchUpIds,
      });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.info).toMatch(/ratingsPolicy/);
      expect(record()).toEqual(before);
    },
  );

  // attachPolicies refuses an incomplete ratings policy, so this is a record built outside the API
  it('refuses an attached ratings policy that is incomplete, and writes nothing', () => {
    const { matchUpIds } = setup();
    const withIncomplete = record();
    withIncomplete.appliedPolicies = { [POLICY_TYPE_RATINGS]: { policyName: 'incomplete' } } as any;
    tournamentEngine.setState(withIncomplete);
    const before = record();
    const result: any = scaleEngine.generateDynamicRatings({ updateParticipantRatings: true, matchUpIds });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toMatch(/attached ratings policy/);
    expect(record()).toEqual(before);
  });
});
