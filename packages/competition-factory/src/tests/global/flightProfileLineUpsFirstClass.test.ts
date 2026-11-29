import { describe, expect, it } from 'vitest';

import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { findExtension } from '@Helpers/extensions/findExtension';
import { FLIGHT_PROFILE, LINEUPS } from '@Constants/extensionConstants';

const promotions = [
  {
    name: FLIGHT_PROFILE,
    attribute: 'flightProfile',
    record: { eventId: 'e1' },
    value: { flights: [{ drawId: 'd1', flightNumber: 1 }] },
  },
  { name: LINEUPS, attribute: 'lineUps', record: { drawId: 'd1' }, value: { 'team-1': [{ participantId: 'p1' }] } },
];

describe('flight profiles and lineups on stored records', () => {
  it.each(promotions)(
    'reads and promotes a legacy $attribute on the next write',
    ({ name, attribute, record, value }) => {
      const element = { ...record, extensions: [{ name, value }] };
      expect(firstClassOrExtension({ element, attribute, name })).toEqual(value);
      setFirstClassOrExtension({ element, attribute, name, value });
      expect(element).toMatchObject({ [attribute]: value });
      expect(findExtension({ element, name }).extension).toBeUndefined();
    },
  );

  it.each(promotions)(
    'prefers native $attribute and clears both shapes on removal',
    ({ name, attribute, record, value }) => {
      const element = { ...record, [attribute]: value, extensions: [{ name, value: {} }] };
      expect(firstClassOrExtension({ element, attribute, name })).toEqual(value);
      setFirstClassOrExtension({ element, attribute, name, value: undefined });
      expect(element).not.toHaveProperty(attribute);
      expect(findExtension({ element, name }).extension).toBeUndefined();
    },
  );
});
