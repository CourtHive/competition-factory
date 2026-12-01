import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as esm from 'tods-competition-factory';
import * as esmGovernors from 'tods-competition-factory/governors';
import * as bareEsm from './bareAsyncEngine.mjs';

const require = createRequire(import.meta.url);
const cjs = require('tods-competition-factory');
const owners = [esmGovernors.availabilityGovernor, require('tods-competition-factory/governors').availabilityGovernor];
const engines = [esm, cjs, bareEsm, require('./bareAsyncEngine.cjs')];
const name = 'hhmmToMinutes';
const directive = { method: name, params: {} };

function assertRefusal(result) {
  assert.equal(result.error?.code, 'ERR_METHOD_REMOVED');
  assert.equal(result.context.method, name);
}

for (const api of engines) {
  for (const owner of owners) {
    const first = api.asyncEngine(true);
    const second = api.asyncEngine(true);
    let writes = 0;
    const custom = { [name]: () => ({ success: true, fromCustom: true }) };
    first.importMethods({
      countWrite: () => {
        writes++;
        return { success: true };
      },
    });
    assert.equal(Object.hasOwn(first, name), false);
    assert.equal(Object.hasOwn(second, name), false);
    first.importMethods({ ...owner });
    assertRefusal(await first[name]({}));
    assertRefusal(await first.execute(directive));
    assertRefusal(await first.executionQueue([{ method: 'countWrite', params: {} }, directive]));
    assert.equal(writes, 0);
    assert.equal(typeof first.calculateCapacityStats, 'function');
    assert.equal(Object.hasOwn(second, name), false);
    assert.equal((await first.execute({ method: 'unknownGovernorName' })).error.code, 'ERR_NOT_FOUND_METHOD');

    second.importMethods(custom);
    assert.equal((await second[name]({})).fromCustom, true);
    assert.equal((await second.executionQueue([directive])).results[0].fromCustom, true);
    // Direct methods belong to an engine. The state provider takes precedence for both engines' queues.
    assert.equal((await first.executionQueue([directive])).results[0].fromCustom, true);
    assertRefusal(await first[name]({}));
    second.importMethods(owner);
    assertRefusal(await second[name]({}));
    second.importMethods(custom);
    assert.equal((await second[name]({})).fromCustom, true);
  }
}
assert.equal(esm.availability.hhmmToMinutes('09:30'), 570);
assert.equal(cjs.availability.hhmmToMinutes('09:30'), 570);
