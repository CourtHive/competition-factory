type GovernorMethodNames = Readonly<Record<string, readonly string[]>>;

/**
 * Which governors provide a method, for METHOD_NOT_LOADED. The table is not imported here: registering a governor
 * (registerBuiltinPreviewMethods) installs it, so it enters a bundle only with a governor. An engine in a bundle that
 * imports no governor never has it, and a name it does not carry stays METHOD_NOT_FOUND.
 */
let governorsByMethod: Map<string, string[]> | undefined;

export function installGovernorMethodNames(names: GovernorMethodNames): void {
  if (governorsByMethod) return;
  const index = new Map<string, string[]>();
  for (const [governor, methods] of Object.entries(names)) {
    for (const method of methods) {
      const governors = index.get(method);
      if (governors) governors.push(governor);
      else index.set(method, [governor]);
    }
  }
  governorsByMethod = index;
}

/** The governors whose functions include `methodName`, in name order; undefined when none does or none is registered. */
export function governorsProviding(methodName: string): string[] | undefined {
  const governors = governorsByMethod?.get(methodName);
  return governors ? [...governors] : undefined;
}
