import { getGlobalLog, purgeGlobalLog, pushGlobalLog } from '@Functions/global/globalLog';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { setTournamentName } from '@Mutate/tournaments/tournamentDetails';
import { registerPreviewMethod } from '@Forge/previewMethods';
import { afterEach, describe, expect, it } from 'vitest';
import { rgbToHex } from '@Functions/global/logColors';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import {
  MODIFY_POSITION_ASSIGNMENTS,
  MODIFY_SEED_ASSIGNMENTS,
  MUTATIONS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
  purgeGlobalLog();
  setClock();
  tournamentEngine.reset();
});

describe('seed notices for round robin groups', () => {
  it('delivers a seed notice for each group changed in one queue', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN }],
      setState: true,
    });
    const tournamentId = tournamentRecord.tournamentId;
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const groups = drawDefinition.structures[0].structures;
    expect(groups.length).toEqual(2);
    const firstParticipant = (group: any) =>
      group.positionAssignments.find((assignment: any) => assignment.participantId).participantId;

    const delivered: any[] = [];
    setSubscriptions({
      subscriptions: { [MODIFY_SEED_ASSIGNMENTS]: (payloads: any[]) => delivered.push(...payloads) },
    });

    let result: any = tournamentEngine.executionQueue(
      groups.map((group: any, index: number) => ({
        method: 'modifySeedAssignment',
        params: {
          participantId: firstParticipant(group),
          structureId: group.structureId,
          seedValue: index + 1,
          tournamentId,
          drawId,
        },
      })),
    );
    expect(result.success).toEqual(true);

    // both groups persist their seed
    const stored = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structures;
    expect(stored.map((group: any) => group.seedAssignments?.length)).toEqual([1, 1]);

    result = delivered.map((payload) => payload.structureId).sort();
    expect(result).toEqual(groups.map((group: any) => group.structureId).sort());
  });
});

describe('seed notices for a deleted draw', () => {
  it('drops the queued seed notices of a draw deleted later in the queue', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN }],
      setState: true,
    });
    const tournamentId = tournamentRecord.tournamentId;
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const [group] = drawDefinition.structures[0].structures;
    const participantId = group.positionAssignments.find((assignment: any) => assignment.participantId).participantId;

    const delivered: any[] = [];
    setSubscriptions({
      subscriptions: { [MODIFY_SEED_ASSIGNMENTS]: (payloads: any[]) => delivered.push(...payloads) },
    });

    const result: any = tournamentEngine.executionQueue([
      {
        method: 'modifySeedAssignment',
        params: { participantId, structureId: group.structureId, seedValue: 1, tournamentId, drawId },
      },
      { method: 'deleteDrawDefinitions', params: { drawIds: [drawId], tournamentId, force: true } },
    ]);
    expect(result.success).toEqual(true);
    expect(delivered).toEqual([]);
  });
});

describe('in-context notices across tournaments', () => {
  it('delivers an in-context notice for each tournament when two share a matchUp id', () => {
    const {
      drawIds: [drawId],
      tournamentRecord: first,
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    // the same draw loaded again under its own tournament, event and draw ids: only the matchUp ids are shared
    const eventId = first.events![0].eventId;
    const serialized = JSON.stringify(first)
      .replaceAll(first.tournamentId, 'second-tournament')
      .replaceAll(eventId, 'second-event')
      .replaceAll(drawId, 'second-draw');
    const second = JSON.parse(serialized);
    tournamentEngine.setState([first, second]);

    const { matchUps } = tournamentEngine.allTournamentMatchUps({ tournamentId: first.tournamentId });
    const { matchUpId } = matchUps.find((m: any) => m.roundNumber === 1);
    const shared = tournamentEngine.allTournamentMatchUps({ tournamentId: second.tournamentId }).matchUps;
    expect(shared.map((m: any) => m.matchUpId)).toContain(matchUpId);

    const delivered: any[] = [];
    setSubscriptions({
      subscriptions: { [UPDATE_INCONTEXT_MATCHUP]: (payloads: any[]) => delivered.push(...payloads) },
    });

    const outcome = { winningSide: 1 };
    const result: any = tournamentEngine.executionQueue([
      { method: 'setMatchUpStatus', params: { tournamentId: first.tournamentId, drawId, matchUpId, outcome } },
      {
        method: 'setMatchUpStatus',
        params: { tournamentId: second.tournamentId, drawId: 'second-draw', matchUpId, outcome },
      },
    ]);
    expect(result.success).toEqual(true);

    const sameMatchUp = delivered.filter((payload) => payload.inContextMatchUp?.matchUpId === matchUpId);
    expect(sameMatchUp.map((payload) => payload.tournamentId).sort()).toEqual(
      [first.tournamentId, second.tournamentId].sort(),
    );
  });
});

describe('assignment notices for a deleted draw', () => {
  it('drops the queued position assignment notices of a draw deleted later in the queue', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const tournamentId = tournamentRecord.tournamentId;
    const { structureId } = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];

    const delivered: any[] = [];
    setSubscriptions({
      subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: (payloads: any[]) => delivered.push(...payloads) },
    });

    const result: any = tournamentEngine.executionQueue([
      {
        method: 'swapDrawPositionAssignments',
        params: { drawPositions: [1, 2], structureId, tournamentId, drawId },
      },
      { method: 'deleteDrawDefinitions', params: { drawIds: [drawId], tournamentId, force: true } },
    ]);
    expect(result.success).toEqual(true);
    expect(delivered).toEqual([]);
  });

  it('delivers the position assignment notice when the draw is kept', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const tournamentId = tournamentRecord.tournamentId;
    const { structureId } = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];

    const delivered: any[] = [];
    setSubscriptions({
      subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: (payloads: any[]) => delivered.push(...payloads) },
    });
    const result: any = tournamentEngine.executionQueue([
      { method: 'swapDrawPositionAssignments', params: { drawPositions: [1, 2], structureId, tournamentId, drawId } },
    ]);
    expect(result.success).toEqual(true);
    expect(delivered.map((payload) => payload.structureId)).toEqual([structureId]);
  });
});

describe('mutation notice at epoch zero', () => {
  it('sends the mutation notice when the clock reads 0', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    expect(setClock(() => 0).success).toEqual(true);

    const delivered: any[] = [];
    setSubscriptions({ subscriptions: { [MUTATIONS]: (payloads: any[]) => delivered.push(...payloads) } });

    const result: any = tournamentEngine.addTournamentTimeItem({ timeItem: { itemType: 'NOTE', itemValue: 'zero' } });
    expect(result.success).toEqual(true);

    const { tournamentRecord } = tournamentEngine.getTournament();
    const note = tournamentRecord.timeItems.find((item: any) => item.itemType === 'NOTE');
    expect(note.createdAt).toEqual(new Date(0).toISOString());

    expect(delivered.length).toEqual(1);
    expect(delivered[0].timeStamp).toEqual(0);
  });
});

describe('previewed mutation notice at epoch zero', () => {
  it('lists the mutation notice a nested queue would send when the clock reads 0', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    expect(setClock(() => 0).success).toEqual(true);
    setSubscriptions({ subscriptions: { [MUTATIONS]: () => undefined } });

    const write = () => {
      throw new Error('ordinary closure dispatched');
    };
    tournamentEngine.importMethods({ write, setTournamentName });
    registerPreviewMethod(tournamentEngine, write, (_params: any, receiver: any) => {
      const nested = receiver.executionQueue([{ method: 'setTournamentName', params: { tournamentName: 'zero' } }]);
      expect(nested.success).toEqual(true);
      return { success: true };
    });

    const result: any = tournamentEngine.dryRun([{ method: 'write' }]);
    expect(result.wouldSucceed).toEqual(true);
    const mutations = result.willEmitNotices.find((notice: any) => notice.topic === MUTATIONS);
    expect(mutations?.payloads?.[0]?.timeStamp).toEqual(0);
  });
});

describe('global log', () => {
  it('returns entries that do not alias the stored log', () => {
    pushGlobalLog({ method: 'original', value: 1 }, true);
    const [entry] = getGlobalLog();
    entry.method = 'changed';
    entry.value = 2;
    expect(getGlobalLog()).toEqual([{ method: 'original', value: 1 }]);
  });
});

describe('rgbToHex', () => {
  it('pads every channel to two hex digits', () => {
    expect(rgbToHex([1, 16, 0])).toEqual('011000');
    expect(rgbToHex([17, 0, 0])).toEqual('110000');
    expect(rgbToHex([1, 16, 0])).not.toEqual(rgbToHex([17, 0, 0]));
  });
});
