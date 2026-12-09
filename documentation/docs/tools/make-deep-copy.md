---
title: makeDeepCopy
---

Makes a deep copy of a JSON object; used internally by default to ensure that objects returns by factory query methods are immutable.

```ts
import { tools } from 'competition-factory';

const element = { participantName: 'Ada', extensions: [{ name: 'level', value: { a: 1 } }] };

// (element, convertExtensions, internalUse, removeExtensions)
const copy = tools.makeDeepCopy(element, false, false, false);
```

`removeExtensions`, when true, replaces every `extensions` array in the copy with `[]`.

The copy is not value-faithful in every case:

- a `null` attribute value becomes `undefined`: the key is kept, but it vanishes when the copy is serialised to JSON;
- a `Date` becomes its ISO string;
- a function is returned by reference, not copied;
- with `convertExtensions`, an extension whose value is `null` or `undefined` is dropped.

## convertExtensions

When **convertExtensions** is **true**, [CODES](/docs/data-standards#codes) extensions objects are converted as follows:

```ts
const original = { extensions: [{ name: 'extensionName', value: { a: 1 } }] };

const converted = tools.makeDeepCopy(original, true);
// converted: { _extensionName: { a: 1 } }
```

This is useful for inContext representations of elements such as participants where "accessor strings" can be used to directly access values rather than searching through arrays of extensions; a good example of this is in Avoidance Policies.

## Disabling deep copies

In server environments where it is desireable for objects originating in back end storage (such as Mongo) to be modified directly, it is possible to disable `makeDeepCopy` several ways:

```ts
import { globalState } from 'competition-factory';
const { setDeepCopy } = globalState;

const deepCopyOptions = { threshold: 20 }; // see deepCopyOptions below

engine.setState(tournamentRecord, false, deepCopyOptions);

setDeepCopy(false, deepCopyOptions);
```

## internalUse and deepCopyOptions

`internalUse` is a boolean parameter which is sometimes used **_within_** factory methods to specify that `makeDeepCopy` must be used regardless; it pertains to methods which return **inContext** data which should never be persisted. There are some cases where this can cause problems, so a method is provided to configure how `makeDeepCopy` behaves in scenarios where it is disabled but must be used internally.

```ts
import { globalState } from 'competition-factory';
const { setDeepCopy } = globalState;

const deepCopyOptions = {
  threshold: 20, // optional integer to limit the depth of the deep copy
  stringify: [], // any object keys in this array will be stringified (using a .toString() function if present on the object)
  toJSON: [], // any object keys in this array will be converted to JSON if there is a .toJSON() function on the object
  ignore: [], // any object keys in this array are left out of an internalUse copy; an ordinary copy keeps them
};

setDeepCopy(false, deepCopyOptions);
```
