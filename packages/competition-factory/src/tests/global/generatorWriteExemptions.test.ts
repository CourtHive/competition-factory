import { KNOWN_WRITERS, matchesWriterGate, OPT_IN } from '@Tests/testHarness/queryPurity/knownWriters';
import methodKinds from '@Tests/testHarness/queryPurity/methodKinds.json';
import { expect, it } from 'vitest';

it('retires each generator exemption with its attach method and reaches an empty table', () => {
  const splits = [
    ['addGeneratedEvents', ['generateEventsFromTieFormat', 'generateTournamentRecord']],
    ['appendGeneratedFlights', ['generateFlightProfile']],
    ['applyGeneratedDrawTopology', ['generateDrawTypeAndModifyDrawDefinition']],
    ['attachGeneratedLineUps', ['generateLineUps']],
  ] as const;
  const remaining = splits.flatMap(([writer, generators]) =>
    Object.hasOwn(methodKinds, writer) ? [] : [...generators],
  );
  expect(Object.keys(KNOWN_WRITERS).sort()).toEqual(remaining.sort());
});

it('checks a planted opt-in writer even when the package has no exemptions', () => {
  const gate = { when: { attach: true }, disposition: OPT_IN };
  expect(matchesWriterGate(gate, {})).toBe(false);
  expect(matchesWriterGate(gate, { attach: false })).toBe(false);
  expect(matchesWriterGate(gate, { attach: true })).toBe(true);
});
