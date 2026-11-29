/**
 * CODES Phase 4 — first-class promotion of flat scalar / object extensions:
 *   - `factory` (Tournament)
 *   - `delegatedOutcome` (MatchUp)
 *   - `disableAutoCalc` (MatchUp)
 *   - `disableLinks` (PositionAssignment)
 *   - `disabled` (Venue, Court)
 *   - `roundTarget` (Entry, Structure)
 *   - `draftState` (DrawDefinition)
 *   - `competitionState` (DrawDefinition)
 *
 * `linkedTournamentIds` is intentionally NOT in Phase 4 — its legacy extension
 * value is `{tournamentIds: string[]}` while the CODES first-class shape would
 * be a flat `string[]`. That shape translation is deferred to Phase 7's
 * `migrateTournamentRecord` utility.
 */
import { describe, expect, it } from 'vitest';

import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { findExtension } from '@Helpers/extensions/findExtension';

// constants
import {
  COMPETITION_STATE,
  DELEGATED_OUTCOME,
  DISABLE_AUTO_CALC,
  DISABLE_LINKS,
  DISABLED,
  DRAFT_STATE,
  FACTORY,
  ROUND_TARGET,
} from '@Constants/extensionConstants';

type Promotion = { name: string; attribute: string; value: any };

const promotions: Promotion[] = [
  { name: FACTORY, attribute: 'factory', value: { version: '5.0.0-alpha.0' } },
  { name: DELEGATED_OUTCOME, attribute: 'delegatedOutcome', value: { winningSide: 1 } },
  { name: DISABLE_AUTO_CALC, attribute: 'disableAutoCalc', value: true },
  { name: DISABLE_LINKS, attribute: 'disableLinks', value: true },
  { name: DISABLED, attribute: 'disabled', value: true },
  { name: DISABLED, attribute: 'disabled', value: { dates: ['2026-01-05'] } },
  { name: ROUND_TARGET, attribute: 'roundTarget', value: 2 },
  { name: DRAFT_STATE, attribute: 'draftState', value: { status: 'COLLECTING_PREFERENCES' } },
  { name: COMPETITION_STATE, attribute: 'competitionState', value: { roundStates: {} } },
];

describe('first-class scalar storage', () => {
  it.each(promotions)('reads and replaces a stored legacy $attribute', ({ name, attribute, value }) => {
    const element: any = { extensions: [{ name, value }] };
    expect(firstClassOrExtension({ element, attribute, name })).toEqual(value);
    setFirstClassOrExtension({ element, attribute, name, value });
    expect(element[attribute]).toEqual(value);
    expect(findExtension({ element, name }).extension).toBeUndefined();
  });

  it.each(promotions)('prefers $attribute on a record containing both shapes', ({ name, attribute, value }) => {
    const element = { [attribute]: value, extensions: [{ name, value: 'stale' }] };
    expect(firstClassOrExtension({ element, attribute, name })).toEqual(value);
  });

  it.each(promotions)('clears both stored shapes for $attribute', ({ name, attribute, value }) => {
    const element = { [attribute]: value, extensions: [{ name, value }] };
    setFirstClassOrExtension({ element, attribute, name, value: undefined });
    expect(element[attribute]).toBeUndefined();
    expect(findExtension({ element, name }).extension).toBeUndefined();
  });
});
