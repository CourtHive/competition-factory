<!-- part: availabilityGovernor -->

<!-- end generated governor table -->

#### availabilityGovernor

- Call former availability engine methods on the `availability` export from `competition-factory` with their original names and arguments. [#6773](https://github.com/CourtHive/competition-factory/pull/6773)
- Replace remaining `availabilityGovernor` imports for positional helpers, evaluators, constants and types with `availability`. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)
- Build availability blocks directly wherever you used `todsAvailabilityToBlocks` or `dateAvailabilityToBlocks`. [#6711](https://github.com/CourtHive/competition-factory/pull/6711)

<!-- dateAvailabilityToBlocks also landed directly on dev in c3384691a9. -->

- Rename `TodsDateAvailability`, `TodsVenue` and `TodsCourt` to `VenueDateAvailability`, `AvailabilityVenue` and `AvailabilityCourt`. [#6711](https://github.com/CourtHive/competition-factory/pull/6711)
- Replace `availabilityConstants` with `dayStateConstants`. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
