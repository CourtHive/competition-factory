import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as esm from 'tods-competition-factory';
import * as esmGovernors from 'tods-competition-factory/governors';
import * as bareEsm from './bareAsyncEngine.mjs';

const require = createRequire(import.meta.url);
const cjs = require('tods-competition-factory');
const cjsGovernors = require('tods-competition-factory/governors');
const owners = [esmGovernors.availabilityGovernor, cjsGovernors.availabilityGovernor];
const engines = [esm, cjs, bareEsm, require('./bareAsyncEngine.cjs')];
const name = 'hhmmToMinutes';
const directive = { method: name, params: {} };

function assertRefusal(result, retiredName = name) {
  assert.equal(result.error?.code, 'ERR_METHOD_REMOVED');
  assert.equal(result.context.method, retiredName);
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
    // the five positional helpers followed the retired routes off the governor at 8.0.0
    assertRefusal(await first.calculateCapacityStats({}), 'calculateCapacityStats');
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

const sections = {
  matchUpGovernor: {
    query: [
      'calculateMatchUpMargin',
      'getMatchUpRatingDelta',
      'getMatchUpType',
      'participantScheduledMatchUps',
      'predictMatchUpCompetitiveBands',
      'validMatchUp',
      'validMatchUps',
    ],
    mutate: [],
  },
  participantGovernor: {
    query: [
      'getParticipantTimeItem',
      'getPresenceExpectation',
      'getPresenceRules',
      'getScaleValues',
      'validateLineUp',
      'validatePresenceAttribution',
    ],
    mutate: [],
  },
  entriesGovernor: {
    query: [
      'getEffectiveRegistrationProfile',
      'getEntryFeeRange',
      'getEventEntryFees',
      'isIndeterminateFee',
      'resolveEntryFee',
    ],
    mutate: [],
  },
  eventGovernor: {
    query: ['getEligibleEvents', 'getEventCompleteness'],
    mutate: ['removeScaleValues', 'validateCategory'],
  },
};

async function checkSection(api, namespace, expected, absent) {
  const engine = api.asyncEngine(true);
  engine.importMethods({ ...namespace, supportedControl: () => ({ success: true }) });
  assert.equal((await engine.supportedControl({})).success, true);
  for (const method of absent) assert.equal(Object.hasOwn(engine, method), false, method);
  for (const method of expected) {
    const directive = { method, params: {} };
    assertRefusal(await engine[method]({}), method);
    assertRefusal(await engine.execute(directive), method);
    assertRefusal(await engine.executionQueue([directive]), method);
  }
}

for (const api of engines) {
  for (const governors of [esmGovernors, cjsGovernors]) {
    for (const [owner, { query, mutate }] of Object.entries(sections)) {
      const namespace = governors[owner];
      await checkSection(api, namespace, [...query, ...mutate], []);
      await checkSection(api, namespace.query, query, mutate);
      await checkSection(api, namespace.mutate, mutate, query);
    }
    const queries = Object.values(sections).flatMap(({ query }) => query);
    await checkSection(api, governors.queryGovernor, queries, sections.eventGovernor.mutate);
  }
}
