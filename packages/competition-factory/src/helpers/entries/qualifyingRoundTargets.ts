type RoundTargeted = { roundTarget?: number };

/** The MAIN round a qualifying profile's qualifiers enter: an absent `roundTarget` means round 1. */
export function resolveRoundTarget(profile?: RoundTargeted): number {
  return profile?.roundTarget ?? 1;
}

/** A copy of the profiles in resolved `roundTarget` order; the caller's array is left as it was. */
export function sortByRoundTarget<T extends RoundTargeted>(profiles: T[]): T[] {
  return profiles.toSorted((a, b) => resolveRoundTarget(a) - resolveRoundTarget(b));
}

/** The first resolved `roundTarget` that two profiles share, or undefined when each profile's is distinct. */
export function findSharedRoundTarget(profiles?: RoundTargeted[]): number | undefined {
  if (!Array.isArray(profiles)) return undefined;
  const seen = new Set<number>();
  for (const profile of profiles) {
    const roundTarget = resolveRoundTarget(profile);
    if (seen.has(roundTarget)) return roundTarget;
    seen.add(roundTarget);
  }
  return undefined;
}
