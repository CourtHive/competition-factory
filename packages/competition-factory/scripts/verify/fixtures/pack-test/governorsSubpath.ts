/**
 * The `competition-factory/governors` subpath, type-checked against the installed tarball under
 * the `bundler` resolution a client build uses: it must carry the same governors, with the same
 * types, as the package root.
 */

import { queryGovernor as subpathQueryGovernor } from 'competition-factory/governors';
import * as governorsSubpath from 'competition-factory/governors';
import { queryGovernor } from 'competition-factory';

export const sameQueryGovernor: typeof queryGovernor = subpathQueryGovernor;
export const subpathGetParticipants: typeof queryGovernor.getParticipants =
  governorsSubpath.queryGovernor.getParticipants;
