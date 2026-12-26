import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants
import { ABANDONED, CANCELLED, IN_PROGRESS, INCOMPLETE, SUSPENDED } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'status-on-an-open-dual';
const duals = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((matchUp) => matchUp.tieMatchUps);

afterEach(() => vi.restoreAllMocks());

it.each([IN_PROGRESS, SUSPENDED, INCOMPLETE, CANCELLED, ABANDONED])(
  'an open dual named %s changes its status and nothing else',
  (matchUpStatus) => {
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          tieFormat: {
            winCriteria: { valueGoal: 2 },
            collectionDefinitions: [
              {
                matchUpFormat: 'SET3-S:6/TB7',
                collectionName: 'Singles',
                collectionId: 'singles',
                matchUpType: SINGLES,
                matchUpCount: 3,
                matchUpValue: 1,
              },
            ],
          },
          drawType: SINGLE_ELIMINATION,
          eventType: TEAM,
          drawSize: 4,
          drawId,
        },
      ],
      nonRandom: 9,
      setState: true,
    });
    const [{ matchUpId }, ...others] = duals();
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    expect(engine.setMatchUpStatus({ outcome: { matchUpStatus }, matchUpId, drawId }).success).toBe(true);
    expect(recorder).not.toHaveBeenCalled();

    const [dual, ...rest] = duals();
    expect(dual).toMatchObject({ matchUpStatus, matchUpId });
    expect(dual.winningSide).toBeUndefined();
    expect(defined(dual.tieMatchUps).every((line) => !line.winningSide)).toBe(true);
    expect(rest.map((other) => [other.matchUpStatus, other.drawPositions])).toEqual(
      others.map((other) => [other.matchUpStatus, other.drawPositions]),
    );
  },
);
