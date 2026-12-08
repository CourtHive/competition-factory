type RoundTargeted = { roundTarget?: number };

/** The MAIN round a qualifying profile's qualifiers enter: an absent `roundTarget` means round 1. */
export function resolveRoundTarget(profile?: RoundTargeted): number {
  return profile?.roundTarget ?? 1;
}

/** A copy of the profiles in resolved `roundTarget` order; the caller's array is left as it was. */
export function sortByRoundTarget<T extends RoundTargeted>(profiles: T[]): T[] {
  return profiles.toSorted((a, b) => resolveRoundTarget(a) - resolveRoundTarget(b));
}

/**
 * Profiles that share a resolved `roundTarget` are parallel qualifying structures into the same MAIN round. Returns, for
 * each profile (by its index in the caller's array), its 1-based ordinal among the profiles feeding its round, or
 * undefined when it is the only one.
 */
export function getParallelOrdinals(profiles?: RoundTargeted[]): (number | undefined)[] {
  if (!Array.isArray(profiles)) return [];
  const counts = new Map<number, number>();
  for (const profile of profiles) {
    const roundTarget = resolveRoundTarget(profile);
    counts.set(roundTarget, (counts.get(roundTarget) ?? 0) + 1);
  }
  const ordinals = new Map<number, number>();
  return profiles.map((profile) => {
    const roundTarget = resolveRoundTarget(profile);
    if ((counts.get(roundTarget) ?? 0) < 2) return undefined;
    const ordinal = (ordinals.get(roundTarget) ?? 0) + 1;
    ordinals.set(roundTarget, ordinal);
    return ordinal;
  });
}
