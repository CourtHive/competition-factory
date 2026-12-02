import { asyncEngine, competitionEngineAsync, tournamentEngineAsync } from '../../index';

// Never executed. The lint regression loads this as a real typed consumer file.
export async function asyncConsumerLintFixture(): Promise<void> {
  competitionEngineAsync.addEvent({ event: { eventName: 'Example' } }); // floating
  tournamentEngineAsync.getCompetitionFormat(); // floating
  asyncEngine(true).getEvents(); // floating
  competitionEngineAsync.execute({ method: 'getEvents' }); // floating
  competitionEngineAsync.executionQueue([]); // floating
  competitionEngineAsync.waitFor('addMatchUps'); // floating

  competitionEngineAsync.getState();
  // a name retired in 8.0.0 returns its refusal synchronously, so it does not float
  tournamentEngineAsync.calculateCapacityStats({});
  competitionEngineAsync.importMethods({});
  competitionEngineAsync.on('addMatchUps', () => undefined);
  await tournamentEngineAsync.getEvents();
  void tournamentEngineAsync.getEvents();
}
