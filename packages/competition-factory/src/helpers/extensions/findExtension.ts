import { decorateResult } from '@Functions/global/decorateResult';

// constants and types
import { DrawDefinition, Event, Extension, Tournament } from '@Types/tournamentTypes';
import { MISSING_VALUE, NOT_FOUND } from '@Constants/errorConditionConstants';
import { ResultType, TournamentRecords } from '@Types/factoryTypes';

const stack = 'extensionQueries';

type Discoverable = { [key: string]: { extensions?: Extension[] } | undefined };

type FindExtensionType = {
  tournamentRecords?: TournamentRecords;
  /** with `discover`, the records searched for the named extension (the engine resolves them from their ids) */
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  event?: Event;
  /** search the records given (`true`), or those of the keys named, when no `element` is given */
  discover?: boolean | string[];
  element?: { extensions?: Extension[] };
  name: string;
};

/** `V` is what the caller knows the named extension's value to be; it is `unknown` unless stated */
type ExtensionResult<V> = ResultType & {
  extension?: Extension & { value: V };
};
type Found<V> = ExtensionResult<V>['extension'];

export function findExtension<V = unknown>({
  discover, // boolean or array of keys to discover extensions on specified params
  element,
  name,
  ...params
}: FindExtensionType): ExtensionResult<V> {
  if (!element || !name) {
    if (discover && params) {
      const attr = Object.keys(params)
        .filter((key) => typeof discover === 'boolean' || (Array.isArray(discover) && discover.includes(key)))
        .find((key) => {
          if (!Array.isArray((params as Discoverable)[key]?.extensions)) return false;
          return (params as Discoverable)[key]!.extensions!.find((extension) => extension?.name === name);
        });

      // an empty attr reads as no element
      let element = (attr && (params as Discoverable)[attr]) as { extensions?: Extension[] } | undefined;

      if (!element && params.tournamentRecords) {
        element = Object.values(params.tournamentRecords).find(
          (tournamentRecord) => tournamentRecord.extensions?.length,
        );
      }

      const extension = element?.extensions?.find((extension) => extension?.name === name) as Found<V>;
      const info = !extension ? NOT_FOUND : undefined;

      return { extension, info };
    }
    return decorateResult({ result: { error: MISSING_VALUE }, stack });
  }

  if (!Array.isArray(element.extensions)) return { info: 'no extensions' };

  const extension = element.extensions.find((extension) => extension?.name === name) as Found<V>;

  const info = !extension ? NOT_FOUND : undefined;

  return { extension, info };
}
