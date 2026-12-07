import { getMatchUpFormatMap, removeExtraneousAttributes } from '@Mutate/tournaments/dehydrate';
import { addOnlineResource } from '@Mutate/base/addOnlineResource';
import { addExtension } from '@Mutate/extensions/addExtension';
import { removeNotes } from '@Mutate/base/addRemoveNotes';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import { globalState } from '../../../..';

// constants
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { MODIFY_TOURNAMENT_DETAIL } from '@Constants/topicConstants';
import { SCHEDULE_LIMITS } from '@Constants/extensionConstants';

function subscribe() {
  const notices: any[] = [];
  globalState.setSubscriptions({
    subscriptions: { [MODIFY_TOURNAMENT_DETAIL]: (payload: any) => notices.push(...payload) },
  });
  return notices;
}

const link = (identifier: string) => ({ identifier, resourceType: 'URL', resourceSubType: 'WEBSITE' });

describe('online resources', () => {
  it('two unnamed links with different identifiers are both kept', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    let result: any = tournamentEngine.addOnlineResource({ onlineResource: link('https://a.example') });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addOnlineResource({ onlineResource: link('https://b.example') });
    expect(result.success).toEqual(true);
    const { onlineResources } = tournamentEngine.getTournament().tournamentRecord;
    expect(onlineResources.map((resource: any) => resource.identifier)).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
  });

  it('a named resource still replaces the one with the same name', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    let result: any = tournamentEngine.addOnlineResource({ onlineResource: { ...link('https://a'), name: 'n' } });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addOnlineResource({ onlineResource: { ...link('https://b'), name: 'n' } });
    expect(result.success).toEqual(true);
    const { onlineResources } = tournamentEngine.getTournament().tournamentRecord;
    expect(onlineResources.map((resource: any) => resource.identifier)).toEqual(['https://b']);
  });

  it('the stored resource is not the object the caller passed', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    const onlineResource: any = link('https://a.example');
    let result: any = addOnlineResource({ tournamentRecord, onlineResource });
    expect(result.success).toEqual(true);
    onlineResource.identifier = 'https://changed.example';
    expect(tournamentRecord.onlineResources?.[0].identifier).toEqual('https://a.example');
  });

  it('removing from a tournament with no resources writes and announces nothing', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    delete tournamentRecord.onlineResources;
    tournamentEngine.setState(tournamentRecord);
    const notices = subscribe();
    let result: any = tournamentEngine.removeOnlineResource({ onlineResource: link('https://a.example') });
    expect(result.success).toEqual(true);
    expect(tournamentEngine.getTournament().tournamentRecord.onlineResources).toBeUndefined();
    expect(notices.length).toEqual(0);
  });

  it('removing an absent resource from a tournament with resources announces nothing', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    let result: any = tournamentEngine.addOnlineResource({ onlineResource: link('https://a.example') });
    expect(result.success).toEqual(true);
    const notices = subscribe();
    result = tournamentEngine.removeOnlineResource({ onlineResource: link('https://other.example') });
    expect(result.success).toEqual(true);
    expect(tournamentEngine.getTournament().tournamentRecord.onlineResources.length).toEqual(1);
    expect(notices.length).toEqual(0);
  });

  it('removing a resource that is there still announces the change', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    let result: any = tournamentEngine.addOnlineResource({ onlineResource: link('https://a.example') });
    expect(result.success).toEqual(true);
    const notices = subscribe();
    result = tournamentEngine.removeOnlineResource({ onlineResource: link('https://a.example') });
    expect(result.success).toEqual(true);
    expect(notices.length).toEqual(1);
    expect(notices[0].onlineResources).toEqual([]);
  });
});

describe('removeNotes', () => {
  it.each([[''], [0], [null]])('removes notes holding %s', (notes) => {
    const element: any = { id: 'e', notes };
    const result: any = removeNotes({ element });
    expect(result.success).toEqual(true);
    expect('notes' in element).toEqual(false);
  });
});

describe('attachPolicies', () => {
  it('a later edit to the supplied policy does not change the stored policy', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const policyDefinitions: any = { scoring: { policyName: 'mine', requireParticipantsForScoring: false } };
    let result: any = tournamentEngine.attachPolicies({ policyDefinitions });
    expect(result.success).toEqual(true);
    policyDefinitions.scoring.requireParticipantsForScoring = true;
    policyDefinitions.scoring.policyName = 'edited';
    const { appliedPolicies } = tournamentEngine.getAppliedPolicies();
    expect(appliedPolicies.scoring).toEqual({ policyName: 'mine', requireParticipantsForScoring: false });
  });
});

describe('daily limits replay', () => {
  function twoTournaments() {
    const first = mocksEngine.generateTournamentRecord().tournamentRecord;
    const second = mocksEngine.generateTournamentRecord().tournamentRecord;
    const blanks = [makeDeepCopy(first, false, true), makeDeepCopy(second, false, true)];
    tournamentEngine.setState([first, second]);
    return { first: first.tournamentId, second: second.tournamentId, blanks };
  }

  function storedLimits(tournamentId: string) {
    const { tournamentRecord } = tournamentEngine.getTournament({ tournamentId });
    const extension = tournamentRecord.extensions?.find((ext: any) => ext.name === SCHEDULE_LIMITS);
    return tournamentRecord.scheduling?.dailyLimits?.dailyLimits ?? extension?.value?.dailyLimits;
  }

  it('each tournament replays its own daily limits', () => {
    const { first, second, blanks } = twoTournaments();
    let result: any = tournamentEngine.setMatchUpDailyLimits({ tournamentId: first, dailyLimits: { total: 2 } });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setMatchUpDailyLimits({ tournamentId: second, dailyLimits: { total: 5 } });
    expect(result.success).toEqual(true);

    const { methods } = tournamentEngine.getMatchUpDailyLimitsUpdate();
    tournamentEngine.setState(blanks);
    for (const { method, params } of methods) {
      result = tournamentEngine[method](params);
      expect(result.success).toEqual(true);
    }
    expect(storedLimits(first)).toEqual({ total: 2 });
    expect(storedLimits(second)).toEqual({ total: 5 });
  });

  it('a tournament without limits receives none from another tournament', () => {
    const { first, second, blanks } = twoTournaments();
    let result: any = tournamentEngine.setMatchUpDailyLimits({ tournamentId: first, dailyLimits: { total: 0 } });
    expect(result.success).toEqual(true);

    const { methods } = tournamentEngine.getMatchUpDailyLimitsUpdate();
    tournamentEngine.setState(blanks);
    for (const { method, params } of methods) {
      result = tournamentEngine[method](params);
      expect(result.success).toEqual(true);
    }
    expect(storedLimits(first)).toEqual({ total: 0 });
    expect(storedLimits(second)).toBeUndefined();
  });

  it('identical limits replay once to every tournament', () => {
    twoTournaments();
    let result: any = tournamentEngine.setMatchUpDailyLimits({ dailyLimits: { total: 3 } });
    expect(result.success).toEqual(true);
    const { methods } = tournamentEngine.getMatchUpDailyLimitsUpdate();
    expect(methods.length).toEqual(1);
    expect(methods[0].params.discover).toEqual(true);
  });

  it('a replay naming a tournament that is not loaded is refused', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    const tournamentRecords = { [tournamentRecord.tournamentId]: tournamentRecord };
    const extension = { name: SCHEDULE_LIMITS, value: { dailyLimits: { total: 1 } } };
    const result: any = addExtension({ tournamentRecords, extension, discover: true, tournamentId: 'missing' });
    expect(result.error).toEqual(MISSING_TOURNAMENT_RECORD);
    expect(tournamentRecord.extensions?.some((ext: any) => ext.name === SCHEDULE_LIMITS)).not.toEqual(true);
  });

  it('the native limits win over a stale legacy extension', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    tournamentRecord.scheduling = { ...tournamentRecord.scheduling, dailyLimits: { dailyLimits: { total: 4 } } } as any;
    tournamentRecord.extensions = [
      ...(tournamentRecord.extensions ?? []),
      { name: SCHEDULE_LIMITS, value: { dailyLimits: { total: 9 } } },
    ];
    tournamentEngine.setState(tournamentRecord);
    const { methods } = tournamentEngine.getMatchUpDailyLimitsUpdate();
    expect(methods.length).toEqual(1);
    expect(methods[0].params.extension.value).toEqual({ dailyLimits: { total: 4 } });
  });
});

describe('matchUpFormat map', () => {
  // an event and one of its draws share an ID; the event's other draw inherits the event's format
  const tournamentRecord: any = {
    events: [
      {
        eventId: 'x',
        matchUpFormat: 'SET3-S:6/TB7',
        drawDefinitions: [
          { drawId: 'x', matchUpFormat: 'SET1-S:4/TB7', structures: [{ structureId: 's1' }] },
          { drawId: 'd2', structures: [{ structureId: 's2' }] },
        ],
      },
    ],
  };

  it("a matchUp in the event's other draw keeps a format that differs from the event's", () => {
    const map = getMatchUpFormatMap({ tournamentRecord });
    const matchUps: any[] = [
      { matchUpId: 'm', structureId: 's2', drawId: 'd2', eventId: 'x', matchUpFormat: 'SET1-S:4/TB7' },
    ];
    removeExtraneousAttributes(matchUps, map);
    expect(matchUps[0].matchUpFormat).toEqual('SET1-S:4/TB7');
  });

  it('an ID shared by an event and a draw holding the same format is kept', () => {
    const record: any = makeDeepCopy(tournamentRecord, false, true);
    record.events[0].drawDefinitions[0].matchUpFormat = 'SET3-S:6/TB7';
    expect(getMatchUpFormatMap({ tournamentRecord: record }).x).toEqual('SET3-S:6/TB7');
  });
});
