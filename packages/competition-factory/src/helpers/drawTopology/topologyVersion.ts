import type { DrawDefinition } from '@Types/tournamentTypes';
import { canonicalJson } from '@Tools/canonicalJson';

/** Notice delivery stamps updatedAt on the structures and matches. A retry compares their stored contents. */
export function topologyVersion({ drawId, structures, links }: DrawDefinition): string {
  const serialized = JSON.stringify({ drawId, structures, links }, (key, value) =>
    key === 'updatedAt' ? undefined : value,
  );
  return canonicalJson(JSON.parse(serialized));
}
