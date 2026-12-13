import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import {
  disableNotifications,
  enableNotifications,
  notificationsDisabled,
  setSubscriptions,
  suspendNotifications,
} from '@Global/state/globalState';

// constants
import { MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';

/**
 * A CALLER'S disableNotifications() SURVIVES AN ENGINE CALL. The engine composes some changes on a working copy
 * with notifications suppressed, and used to end that with enableNotifications(): a caller who had disabled
 * notifications found them back on part way through the call, with the rest of the call's notices delivered.
 * Suppression now ends by putting notifications back as they were found (suspendNotifications).
 */
describe('notification suspension', () => {
  let deliveries: string[] = [];

  beforeEach(() => {
    deliveries = [];
    enableNotifications();
    setSubscriptions({
      subscriptions: {
        [MODIFY_POSITION_ASSIGNMENTS]: () => deliveries.push(MODIFY_POSITION_ASSIGNMENTS),
        [MODIFY_DRAW_DEFINITION]: () => deliveries.push(MODIFY_DRAW_DEFINITION),
      },
    });
  });

  afterEach(() => {
    enableNotifications();
    setSubscriptions({
      subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: () => undefined, [MODIFY_DRAW_DEFINITION]: () => undefined },
    });
  });

  function unpositionedDraw() {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, automated: false }], setState: true });
    const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
    return { drawId, structureId };
  }

  it('control: automated positioning announces itself while notifications are on', () => {
    const { drawId, structureId } = unpositionedDraw();
    let result: any = tournamentEngine.automatedPositioning({ drawId, structureId });
    expect(result.success).toEqual(true);
    expect(deliveries.length).toBeGreaterThan(0);
    expect(notificationsDisabled()).toEqual(false);
  });

  it('leaves notifications disabled, and announces nothing, when the caller had disabled them', () => {
    const { drawId, structureId } = unpositionedDraw();
    disableNotifications();

    let result: any = tournamentEngine.automatedPositioning({ drawId, structureId });
    expect(result.success).toEqual(true);

    // the positioning was written
    const { positionAssignments } = tournamentEngine.getPositionAssignments({ drawId, structureId });
    expect(positionAssignments.filter((assignment: any) => assignment.participantId).length).toEqual(8);
    // and the caller's choice stood through the whole call
    expect(deliveries).toEqual([]);
    expect(notificationsDisabled()).toEqual(true);
  });

  it('puts notifications back as it found them, and may be ended more than once', () => {
    const resume = suspendNotifications();
    expect(notificationsDisabled()).toEqual(true);
    resume();
    resume();
    expect(notificationsDisabled()).toEqual(false);

    disableNotifications();
    const resumeNested = suspendNotifications();
    resumeNested();
    expect(notificationsDisabled()).toEqual(true);
  });
});
