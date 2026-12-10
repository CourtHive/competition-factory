/**
 * Point a bundled namespace's type exports at the types themselves, not at rollup's synthesized aliases.
 *
 * rollup-plugin-dts writes a type member of an `export * as ns` namespace as an alias and exports the alias:
 *
 *   type availability_Block = Block;
 *   declare namespace availability { export type { availability_Block as Block }; }
 *
 * For a consumer that reads `availability.Block`, that is the same type. For a consumer whose declaration emit has to
 * PRINT a type it inferred (`export const block = engine.getBlock(…)`), it is not: TypeScript names an interface,
 * enum or class only through a symbol that IS that declaration, and `availability_Block` is a different symbol. The
 * interface is then unnameable from outside the package (TS4023 / TS2883), although the namespace exports it.
 *
 * Rewriting the specifier to `Block as Block` makes `availability.Block` an export of the interface itself. The same
 * holds for a class or an enum, which rollup exports as a value through `declare const ns_X: typeof X`: the instance
 * (or enum) type is reachable only through the class or enum itself. The alias declarations stay where they are
 * (anything else that names them still resolves, and the `@deprecated` tags injected on them are untouched). Only a
 * namespace's export lists are rewritten, only for a type alias whose whole right-hand side is one bare identifier and
 * for a `typeof` const of a class or enum declared in the same bundle.
 *
 * Returns the new text and the number of specifiers rewritten.
 */
export function pointNamespaceTypeExportsAtTypes(text) {
  const aliases = new Map();
  for (const [, alias, target] of text.matchAll(/^type ([\w$]+) = ([\w$]+);$/gm)) aliases.set(alias, target);
  // `declare const ns_Registry: typeof Registry;` for a class or an enum: the namespace's value export carries the
  // type meaning too, so it must be the class or enum itself for `ns.Registry` to name the instance or enum type.
  const declaredTypes = new Set(
    [...text.matchAll(/^(?:export )?declare (?:abstract )?(?:class|(?:const )?enum) ([\w$]+)\b/gm)].map((m) => m[1]),
  );
  for (const [, alias, target] of text.matchAll(/^declare const ([\w$]+): typeof ([\w$]+);$/gm)) {
    if (declaredTypes.has(target)) aliases.set(alias, target);
  }
  let rewritten = 0;
  const out = text.replace(/^(declare namespace [\w$]+ \{\n)([\s\S]*?)(^\})/gm, (block, head, body, tail) => {
    const next = body.replace(/^(\s*export (?:type )?\{ )(.*)( \};)$/gm, (line, open, list, close) => {
      const specifiers = list.split(', ').map((specifier) => {
        const [local, exported = local] = specifier.split(' as ');
        const target = aliases.get(local);
        if (!target) return specifier;
        rewritten += 1;
        return target === exported ? exported : `${target} as ${exported}`;
      });
      return `${open}${specifiers.join(', ')}${close}`;
    });
    return `${head}${next}${tail}`;
  });
  return { text: out, rewritten };
}
