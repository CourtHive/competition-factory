import { resetDeprecatedNotifyWarnings } from '@Assemblies/engines/parts/deprecatedNotifyParams';
import { getGlobalLog, purgeGlobalLog } from '@Functions/global/globalLog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDevContext } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

/**
 * delayNotify AND doNotNotify ARE DEPRECATED, to be refused at 9.0.0. They are in no method's typed params, so the
 * only place to say so is where they are read: once per parameter, in the global log, which records only under a
 * dev context. Nothing is written to the console.
 */
describe('deprecated notify parameters', () => {
  beforeEach(() => {
    resetDeprecatedNotifyWarnings();
    purgeGlobalLog();
  });
  afterEach(() => {
    setDevContext();
    purgeGlobalLog();
    vi.restoreAllMocks();
  });

  const warnings = (name?: string) =>
    getGlobalLog().filter((entry) => entry.method === 'deprecated' && (!name || entry.parameter === name));

  it.each(['delayNotify', 'doNotNotify'])('logs once when %s is passed under a dev context', (name) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocksEngine.generateTournamentRecord({ setState: true });
    setDevContext(true);

    tournamentEngine.addEvent({ event: { eventName: 'first' }, [name]: true });
    tournamentEngine.addEvent({ event: { eventName: 'second' }, [name]: true });

    expect(warnings(name).length).toEqual(1);
    expect(warnings(name)[0].message).toContain('will be refused in 9.0.0');
    expect(warn).not.toHaveBeenCalled();
    // the parameter still does what it did: this release only announces the removal
    expect(tournamentEngine.getEvents().events.length).toEqual(2);
  });

  it('says nothing without a dev context', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    setDevContext();

    tournamentEngine.addEvent({ event: { eventName: 'quiet' }, doNotNotify: true });
    setDevContext(true);
    expect(warnings().length).toEqual(0);
  });

  it('says nothing about a call that passes neither', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    setDevContext(true);

    tournamentEngine.addEvent({ event: { eventName: 'plain' } });
    expect(warnings().length).toEqual(0);
  });
});
