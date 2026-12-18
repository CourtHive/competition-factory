/**
 * Every key in a record that is present with the value `undefined`.
 *
 * A stored record holds a key with a value, or does not hold the key. A key holding `undefined` survives every copy
 * the engine makes (`getTournament`, `structuredClone`, IndexedDB) but not `JSON.stringify`, so a client's copy and
 * the server's differ for any `'key' in object` read.
 *
 * Each hit is named `kind.key`, where `kind` is the singular of the key that holds the object (`matchUps[]` →
 * `matchUp`, `tieMatchUps[]` → `tieMatchUp`), so one name covers every structure and draw. `path` is one concrete
 * location, for a failure message.
 */
export type UndefinedKey = { name: string; path: string };

const singular = (key: string) => {
  if (key.endsWith('ies')) return `${key.slice(0, -3)}y`;
  if (key.endsWith('s')) return key.slice(0, -1);
  return key;
};

export function undefinedKeyPaths(node: unknown, root = 'record', kind = 'tournament'): UndefinedKey[] {
  const hits: UndefinedKey[] = [];
  const seen = new Set<object>();

  const walk = (value: unknown, path: string, valueKind: string) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      const elementKind = singular(valueKind);
      value.forEach((element, index) => {
        if (element === undefined) hits.push({ name: `${valueKind}[]`, path: `${path}[${index}]` });
        walk(element, `${path}[${index}]`, elementKind);
      });
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (child === undefined) hits.push({ name: `${valueKind}.${key}`, path: `${path}.${key}` });
      walk(child, `${path}.${key}`, key);
    }
  };

  walk(node, root, kind);
  return hits;
}
