import { kinds, walk } from './teamOfferWalk';
import engine from '@Engines/syncEngine';
import { afterEach, it } from 'vitest';

afterEach(() => {
  engine.reset();
});

for (const [index, kind] of kinds.entries()) {
  for (const attach of [false, true]) {
    it.each([false, true])(
      `${kind} manual false, line-ups ${attach}, carry %s accepts all entries after every step`,
      (carry) => walk(kind, index, attach, false, carry),
    );
  }
}
