---
title: A Second Backend
---

## Overview

The test suite can run against a **second implementation** of the engine's methods: any executable that answers an
engine call as this engine does. Calls to the methods it lists are routed to it, and everything else stays on this
engine, so a test that builds a draw with `mocksEngine`, schedules it through the second implementation and asserts
with a query runs unchanged. This page is for **contributors**; consumers of the published package do not need it.

It is opt-in. Without `FACTORY_BACKEND`, the harness does nothing and the suite runs as it always does.

```sh
FACTORY_BACKEND=differential FACTORY_BACKEND_COMMAND=/path/to/executable pnpm vitest run
```

| variable                  | meaning                                                                                                              |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `FACTORY_BACKEND`         | `external`: the second implementation's answer stands. `differential`: both run, and a test fails on any difference. |
| `FACTORY_BACKEND_COMMAND` | the executable                                                                                                       |
| `FACTORY_BACKEND_REPORT`  | optional: a file each worker appends the calls it routed to, per test file and method                                |

With `FACTORY_BACKEND` set, each test may take 180 seconds instead of the suite's 30 (`vitest.config.mts`). A routed
scoring write is followed by a comparison of all five views over the whole history, so a long match costs time that
grows with the square of its points: a volleyball deciding set took 34.5 seconds, and its file up to 297, on a loaded
host. The default suite keeps 30 seconds.

## The reference backend

`src/tests/testHarness/referenceBackend/referenceBackend.mjs` is a conforming second backend, written independently of
the engine: it implements `setTournamentName` and `setTournamentLocalTimeZone` over plain JSON records. It is the
protocol's executable fixture. `referenceBackend.test.ts` runs it in both modes (routed and unrouted methods, a
declined call, a refusal answered the same way by both, the records it stores) and runs deliberately broken variants
of it that the harness must catch: a backend that writes a different record, one that accepts what this engine refuses,
and each way of breaking the version agreement below. The JSON examples on this page are checked against it by
`secondBackendGuide.test.ts`.

To see the whole suite reach it:

```sh
FACTORY_BACKEND=differential \
FACTORY_BACKEND_COMMAND="$PWD/src/tests/testHarness/referenceBackend/referenceBackend.mjs" \
FACTORY_BACKEND_REPORT=/tmp/routed.jsonl pnpm vitest run
```

## What is routed, and what is not

The engine hands the second implementation the **method only**. The sync engine reads an internal hook
(`src/global/state/factoryBackend.ts`, read by `engineInvoke`) that only this harness sets; no package entry point
exports it. Its own work around the method is done either way: the captured clock, `rollbackOnError`, the factory stamp
written after a mutation, and notices. In `differential` mode the two are compared before that stamp is written.

- **Result:** success, or the error's code.
- **Records:** every tournament record, by canonical hash with the factory's version stamps left out; a difference names
  the first paths that differ, with both values.

## The protocol

The protocol has one version, a whole number: **1**. The harness and the reference backend read it from the same file
(`src/tests/testHarness/backendProtocol.json`), and both sides state it everywhere: in the handshake, in every request
and in every answer. A version is never inferred, and nothing defaults to this engine when the two disagree.

### The handshake

`<command> --methods` prints one JSON object: the protocol version, the engine methods it answers, and the
`ScoringEngine` methods it answers (optional; see [the scoring engine class](#the-scoring-engine-class)).

```json title="--methods"
{
  "protocolVersion": 1,
  "methods": ["setTournamentName", "setTournamentLocalTimeZone"],
  "scoringMethods": []
}
```

The harness reads it once per worker, before any test runs. A handshake that states no `protocolVersion`, or another
one, fails the run at setup: no backend is installed, and no test runs on this engine alone in its place.

### A call

`<command> --serve` reads one request per line and writes one answer per line; the harness keeps one such process per
worker behind a synchronous bridge (`backendBridge.ts`: a worker thread and an `Atomics` wait), because engine calls are
synchronous. Every request carries `seq`, its number on that process; an answer should echo it, and one that echoes
another call's number is a harness error rather than an answer to compare (an answer without `seq` is still read).

```json title="request"
{
  "protocolVersion": 1,
  "seq": 1,
  "method": "setTournamentName",
  "params": { "tournamentName": "After" },
  "records": [{ "tournamentId": "t1", "tournamentName": "Before" }],
  "activeTournamentId": "t1",
  "clock": "2026-10-01T12:00:00.000Z",
  "seed": 1234,
  "topics": [],
  "writeMode": "native"
}
```

`params` are the caller's, without the records and active tournament the engine adds and without functions. `clock` is
the instant the call captured; `seed` is where the random stream stands; `topics` are the notice topics the engine has
subscribers for (a method announces to a subscribed topic instead of writing, as the scheduling audit does);
`writeMode` is the schema write mode, which is always `native` (see [retired](#retired-in-800)).

```json title="answer"
{
  "protocolVersion": 1,
  "seq": 1,
  "result": { "success": true },
  "records": [{ "tournamentId": "t1", "tournamentName": "After" }]
}
```

An answer is `{ protocolVersion, seq, result, records, seed? }`. `result` is the method's result, an error as
`{ "error": { "code": "ERR_…" } }`: the harness answers with the engine's own error constant for that code. `records`
are every record, changed or not; in `external` mode they become the engine's state, and each record that changed takes
the factory stamp. `seed`, when given, is where the random stream stands after the call.

`{ protocolVersion, seq, declined: reason }` declines a call the backend does not implement with these params: this
engine then runs it, and the report counts it as `<method> (declined)`, not as routed. A decline is the only answer that
runs a call on this engine.

### The version agreement

Each side refuses a version that is absent or is not its own, **before it reads a record**.

A backend refuses a request by answering, with its records untouched and none returned:

```json title="request without a version"
{ "seq": 1, "method": "setTournamentName", "params": {}, "records": [], "activeTournamentId": "t1" }
```

```json title="refusal"
{
  "protocolVersion": 1,
  "seq": 1,
  "failure": "the request states no protocolVersion (this backend speaks 1)",
  "code": "ERR_BACKEND_PROTOCOL_VERSION_MISSING"
}
```

| code                                    | when                                              |
| --------------------------------------- | ------------------------------------------------- |
| `ERR_BACKEND_PROTOCOL_VERSION_MISSING`  | the handshake, a request or an answer states none |
| `ERR_BACKEND_PROTOCOL_VERSION_MISMATCH` | it states another version                         |

The harness refuses at three points, each by throwing an error that starts with the code: a handshake (at setup), an
answer stating no version or another (before its records are adopted or compared), and any answer carrying `failure`
(a backend's refusal of the request, with the backend's `code`). A refused call fails its test. It is never run on this
engine instead, in either mode, so a backend that has drifted from the protocol cannot pass by being skipped.

**For a Go implementation** (or any other), conformance to version 1 means:

1. `--methods` prints `{ "protocolVersion": 1, "methods": [...] }` (with `scoringMethods` if it answers the scoring
   class). A bare JSON array of names is the pre-8.0.0 handshake and is refused.
2. Every answer, refusals and declines included, carries `"protocolVersion": 1` and echoes `seq`.
3. A request whose `protocolVersion` is missing or is not `1` is answered with `failure` and the code from the table,
   before `records` is read.
4. Without a flag, the executable reads one request from stdin and writes one answer, the same as one `--serve` line,
   so a saved call replays by hand.
5. When the protocol changes, the version changes in `backendProtocol.json`, and an implementation moves with it.

### Retired in 8.0.0

- **The unversioned handshake.** `--methods` printing an array of names; it is refused as stating no version.
- **`--scoring-methods`.** The scoring methods are the handshake's `scoringMethods`.
- **The `bridge` and `legacy` write modes.** Writes are native only from 8.0.0, so `writeMode` is always `native`. A
  backend never receives the other two and need not implement them (records written in them are still read).
- **Installing a backend through the package.** `globalState.setFactoryBackend`, `globalState.getFactoryBackend` and
  the `FactoryBackend` and `FactoryBackendCall` types are no longer exported; the hook is internal to the repository and
  set only by this harness.

## The scoring engine class

`ScoringEngine` is a class, not an engine method, so it is routed per instance (`scoringBackend.ts`), under
`differential` only, for the methods the handshake lists in `scoringMethods`. The first routed call on an instance
opens a **session** in the serving process from the instance as it stands (its options, `getState()` and
`getSupplementaryState()`); every later call on that instance goes to the same session, so the second implementation
keeps its own timeline and redo stack. The views are routed like the writes (`getScoreboard`, `getInputLevels`,
`getInputMode`, `getEpisodes`, `getStatistics`, with their options as `params`): a view the second implementation
lists is compared on every call a test makes to it, and again after every routed write, so it is graded on every state
a write leaves and not only where a test happens to read it. After each call the two are compared on the scoring corpus's
observable: what the call returned, the score, the timeline's shape, the servers, the undo and redo depths and the
players on court, or the refusal's message. A call that replaces the instance's state (`setState`,
`loadSupplementaryState`, `reset`) reopens its session at the next routed call. Only the outermost call on an instance
is routed. A scoring request carries `protocolVersion`, and its answer is checked as a tournament call's is: before the
instance runs the call. An answer refused for its version, or a `failure`, throws and leaves the instance's state as it
was.

```json title="scoring request"
{
  "protocolVersion": 1,
  "seq": 2,
  "session": "scoring-1234-1",
  "create": { "options": {}, "state": {}, "supplementary": {} },
  "method": "addPoint",
  "params": { "winner": 0 },
  "clock": "2026-10-01T12:00:00.000Z"
}
```

## When a test disagrees

The error names the method, what differs and a file holding the call as it was sent (before this engine ran it). Pipe
that file to the executable to replay the call by hand:

```sh
/path/to/executable < /tmp/backend-call-….json
```

## Files a second backend cannot test

`src/tests/testHarness/backendExclusions.ts` lists, each with its reason, test files that only this engine can run, such
as a file that mocks one of the factory's own modules with `vi.mock`, which no other process can see. An excluded file
runs on this engine alone and the report names it. A file belongs there only for that kind of reason, never because a
second implementation answers it differently.
