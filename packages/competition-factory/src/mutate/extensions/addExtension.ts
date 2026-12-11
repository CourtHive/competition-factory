import { rootExtensionsFingerprint, rootExtensionsNotice } from '@Mutate/tournaments/tournamentDetailNotice';
import { decorateResult } from '@Functions/global/decorateResult';
import { isValidExtension } from '@Validators/isValidExtension';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { nowIso } from '@Tools/clock';

// constants
import {
  ErrorType,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
} from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import { TournamentRecords } from '@Types/factoryTypes';
import { Extension } from '@Types/tournamentTypes';

type AddExtensionArgs = {
  tournamentRecords?: TournamentRecords;
  activeTournamentId?: string;
  creationTime?: boolean;
  tournamentId?: string;
  extension: Extension;
  discover?: boolean;
  element?: { extensions?: Extension[] };
};

export function addExtension(params?: AddExtensionArgs): {
  success?: boolean;
  error?: ErrorType;
} {
  if (typeof params !== 'object') return { error: MISSING_VALUE };
  const stack = 'addExtension';

  if (params?.element && typeof params.element !== 'object')
    return decorateResult({ result: { error: INVALID_VALUES }, stack });

  if (!isValidExtension({ extension: params.extension }))
    return decorateResult({
      result: { error: INVALID_VALUES, info: 'invalid extension' },
      stack,
    });

  if (!params.element) {
    if (params.discover && params.tournamentRecords) {
      // a named tournament receives the extension alone; without one every loaded tournament receives it
      const tournamentRecords = params.tournamentId
        ? [params.tournamentRecords[params.tournamentId]]
        : Object.values(params.tournamentRecords);
      if (tournamentRecords.some((tournamentRecord) => !tournamentRecord))
        return decorateResult({ result: { error: MISSING_TOURNAMENT_RECORD }, stack });
      for (const tournamentRecord of tournamentRecords) {
        const before = rootExtensionsFingerprint(tournamentRecord);
        const result = addExtension({
          extension: params.extension,
          element: tournamentRecord,
        });
        if (result.error) return decorateResult({ result, stack });
        rootExtensionsNotice({ tournamentRecord, before });
      }
      return { ...SUCCESS };
    } else {
      return decorateResult({ result: { error: MISSING_VALUE }, stack });
    }
  }

  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- any falsy extensions value is replaced, not only a missing one
  if (!params.element.extensions) params.element.extensions = [];

  const creationTime = params?.creationTime ?? true;

  // Honour a `createdAt` already on the caller's extension rather than
  // stamping over it — same convention as `addTimeItem`. Inert when nothing is
  // supplied; `creationTime: false` still means "add no createdAt at all".
  // Stamped onto a copy: the caller's object is not written, and an extension added to several
  // elements is not one object shared between them.
  // A deep copy: a shallow one left the extension's value shared, so a later write to the stored value was made to the
  // caller's object (and to every element the same extension was added to)
  const given = makeDeepCopy(params.extension, false, true);
  const extension = creationTime ? { ...given, createdAt: given.createdAt ?? nowIso() } : given;

  // ── Invariant: AT MOST ONE extension per `name`, per element ──
  //
  // Find-and-replace, push only when absent. This is what MAINTAINS the invariant, and readers
  // depend on it: `getAppliedPolicies` and friends resolve an extension with `.find()`, which
  // returns the FIRST match. Writer and reader therefore agree by construction.
  //
  // Nothing ENFORCES the invariant, though — it is upheld here rather than validated on the way in.
  // A record assembled outside this API (hand-built fixture, importer, classic-converter, legacy
  // storage) can carry two extensions of the same name, and every `.find()` reader will silently
  // use the first and ignore the second. That is quiet data loss on a path nothing checks, which is
  // why `analyzeTournament` reports duplicates as `extensionAnomalies` rather than anyone throwing.
  //
  // If you are here because a policy you attached "did not take effect", the cause is more likely a
  // duplicate already on the element than anything wrong with this function.
  const existingExtension = params.element.extensions.find(({ name }) => name === extension.name);
  if (existingExtension) {
    existingExtension.value = extension.value;
  } else if (extension.value) {
    params.element.extensions.push(extension);
  }

  return { ...SUCCESS };
}
