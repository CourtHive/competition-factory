import { beforeEach } from 'vitest';

import { setAuditAuthorityServer, setSaveDrawDeletions } from '@Global/state/globalState';

beforeEach(() => {
  setSaveDrawDeletions(true);
  setAuditAuthorityServer(false);
});
