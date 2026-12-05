import { installGovernorMethodNames } from '@Assemblies/engines/parts/governorMethodLookup';
import { withGovernorRetirements } from '@Assemblies/engines/parts/governorRetirements';
import { GOVERNOR_METHOD_NAMES } from '@Assemblies/engines/parts/governorMethodNames';
import { installPreviewRunner } from './previewRunner';
import { runPrivatePreview } from './privateRuntime';
import {
  setBuiltinPreviewMethods,
  setPreviewMethod,
  type PreviewImplementation,
  type PreviewParams,
} from './previewBindings';

export type { PrivatePreviewEngine, PreviewImplementation, PreviewParams } from './previewBindings';

export function registerBuiltinPreviewMethods<T extends object>(
  namespace: T,
  retired?: Parameters<typeof withGovernorRetirements>[1],
): T {
  installPreviewRunner(runPrivatePreview);
  setBuiltinPreviewMethods(namespace);
  // a registered governor brings the method-name table, so an engine can name the governor a missing method needs
  installGovernorMethodNames(GOVERNOR_METHOD_NAMES);
  return retired ? withGovernorRetirements(namespace, retired) : namespace;
}

/** Bind a raw importMethods function to its implementation for the private engine. */
export function registerPreviewMethod<Params extends object = PreviewParams>(
  engine: object,
  liveMethod: (...args: never[]) => unknown,
  privateImplementation: PreviewImplementation<Params>,
): void {
  setPreviewMethod(engine, liveMethod, privateImplementation);
  installPreviewRunner(runPrivatePreview);
}
