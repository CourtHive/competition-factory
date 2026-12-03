<!-- part: pipeline -->

### Read keyed notices independently of delivery order

Within a subscription topic, index the final payload by entity key. The order of different keys in a batch is
unspecified (#6809). A repeated outcome that changes nothing sends no notice and advances no stamp.
See [Reading outcome notices](/docs/engines/subscriptions#reading-outcome-notices) for coalescing and stamp semantics.

### The outcome pipeline selector is removed

8.0.0 has one outcome pipeline (#6719). v2 has been the default since 7.44.0; `v1` and `differential` stay selectable to the
end of 7.x and are removed in 8.0.0, with the selector itself:

- `engine.outcomePipeline()` and `engine.getOutcomePipeline()`, on the sync and async engines;
- `globalState.setOutcomePipeline()` and `globalState.getOutcomePipeline()`;
- the `outcomePipeline` option of `tools.getMutationFootprint`.

Remove the calls. Nothing replaces them. In 8.0.0 a remaining call returns an error result (`METHOD_REMOVED`, code
`ERR_METHOD_REMOVED`) naming the removed method or option and pointing here; it does not throw. The same holds for
`outcomePipeline` or `getOutcomePipeline` sent as a queue directive.

**The footprint's default changes.** In 7.x, `tools.getMutationFootprint` without the option answered for v1 and
asked for every participant (`participants`) for score entry. In 8.0.0 it answers for the one pipeline, which needs only
the participants the draw references (`drawParticipants`), as a 7.x call passing `outcomePipeline: 'v2'` did. A
storage layer that loads by footprint loads less for score entry.

**A refused `setMatchUpStatus` leaves the record unchanged.** Under v1, the call could leave earlier writes on the
record. In 8.0.0 it checks for refusals before writing, including when rollback is disabled.

The notice-payload audit build (`pnpm build:notice-diagnostics`) turned its write check on with
`setOutcomePipeline('differential', { checkNoticePayloadWrites: true })`. In 8.0.0 the check is on from the moment the
audit build loads.

### Route outcome notices by entity identity

Outcome notices identify the tournament, event, draw and affected structure (#6810). Route a change using
these envelope fields. A diagnostic `context` label may change between versions. With the default stamp scope,
scoring one tournament leaves the factory stamp of a separately loaded tournament untouched.

Subscribe to `UPDATE_INCONTEXT_MATCHUP` to receive the final hydrated matchUp for every result changed by a
call, including a downstream result that was awarded or withdrawn. Each changed result appears once, hydrated
from the tournament record when the batch is delivered.
