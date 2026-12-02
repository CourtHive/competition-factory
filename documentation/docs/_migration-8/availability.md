<!-- part: availabilityGovernor -->

<!-- end generated governor table -->

#### availabilityGovernor

The last five positional helpers followed the retired routes below off `availabilityGovernor` in 8.0.0
([#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/4824eff5ae83e66f9099b3e0c807478424ff860a)): `calculateCapacityStats`, `courtKey`, `formatConflicts`, `getHighestSeverity` and `resolveStatus`.
Call them on the standalone `availability` namespace with the same positional arguments, for example
`availability.calculateCapacityStats(curve)`. An engine call to any of these names returns `ERR_METHOD_REMOVED`.
`availabilityGovernor` now carries only the evaluator definitions and the types, so it mounts no engine method.

| Former call                                   | Replacement                           |
| --------------------------------------------- | ------------------------------------- |
| `availabilityGovernor.calculateCapacityStats` | `availability.calculateCapacityStats` |
| `availabilityGovernor.courtKey`               | `availability.courtKey`               |
| `availabilityGovernor.formatConflicts`        | `availability.formatConflicts`        |
| `availabilityGovernor.getHighestSeverity`     | `availability.getHighestSeverity`     |
| `availabilityGovernor.resolveStatus`          | `availability.resolveStatus`          |

The following governor routes were retired in 8.0.0 ([#6773](https://github.com/CourtHive/competition-factory/pull/6773/commits/14f8f7f98fa99140010ca6376a84ccc17ca98d0b)). Import the standalone namespace from the package root.

```js
import { availability } from 'tods-competition-factory';
const minutes = availability.hhmmToMinutes('09:30');
```

| Retired governor route                                        | Standalone replacement                                |
| ------------------------------------------------------------- | ----------------------------------------------------- |
| `availabilityGovernor.EvaluatorRegistry`                      | `availability.EvaluatorRegistry`                      |
| `availabilityGovernor.applyAvailabilityToTournamentRecord`    | `availability.applyAvailabilityToTournamentRecord`    |
| `availabilityGovernor.buildDayRange`                          | `availability.buildDayRange`                          |
| `availabilityGovernor.buildEdges`                             | `availability.buildEdges`                             |
| `availabilityGovernor.buildSchedulingProfileFromUISelections` | `availability.buildSchedulingProfileFromUISelections` |
| `availabilityGovernor.calculateCourtHours`                    | `availability.calculateCourtHours`                    |
| `availabilityGovernor.clampDragToCollisions`                  | `availability.clampDragToCollisions`                  |
| `availabilityGovernor.clampToDayRange`                        | `availability.clampToDayRange`                        |
| `availabilityGovernor.compareCapacityCurves`                  | `availability.compareCapacityCurves`                  |
| `availabilityGovernor.computePlanItemId`                      | `availability.computePlanItemId`                      |
| `availabilityGovernor.courtDayKey`                            | `availability.courtDayKey`                            |
| `availabilityGovernor.createFollowByEvaluator`                | `availability.createFollowByEvaluator`                |
| `availabilityGovernor.deriveRailSegments`                     | `availability.deriveRailSegments`                     |
| `availabilityGovernor.diffMinutes`                            | `availability.diffMinutes`                            |
| `availabilityGovernor.extractDay`                             | `availability.extractDay`                             |
| `availabilityGovernor.filterCapacityCurve`                    | `availability.filterCapacityCurve`                    |
| `availabilityGovernor.findBlocksContainingTime`               | `availability.findBlocksContainingTime`               |
| `availabilityGovernor.generateCapacityCurve`                  | `availability.generateCapacityCurve`                  |
| `availabilityGovernor.groupConflictsBySeverity`               | `availability.groupConflictsBySeverity`               |
| `availabilityGovernor.hhmmToMinutes`                          | `availability.hhmmToMinutes`                          |
| `availabilityGovernor.intervalsOverlap`                       | `availability.intervalsOverlap`                       |
| `availabilityGovernor.iterateDayTicks`                        | `availability.iterateDayTicks`                        |
| `availabilityGovernor.mergeAdjacentSegments`                  | `availability.mergeAdjacentSegments`                  |
| `availabilityGovernor.mergeOverlappingAvailability`           | `availability.mergeOverlappingAvailability`           |
| `availabilityGovernor.minutesToHhmm`                          | `availability.minutesToHhmm`                          |
| `availabilityGovernor.overlappingRange`                       | `availability.overlappingRange`                       |
| `availabilityGovernor.railsToDateAvailability`                | `availability.railsToDateAvailability`                |
| `availabilityGovernor.rangesOverlap`                          | `availability.rangesOverlap`                          |
| `availabilityGovernor.resolveCourtId`                         | `availability.resolveCourtId`                         |
| `availabilityGovernor.resolveVenueId`                         | `availability.resolveVenueId`                         |
| `availabilityGovernor.runValidationPipeline`                  | `availability.runValidationPipeline`                  |
| `availabilityGovernor.sampleCapacityCurve`                    | `availability.sampleCapacityCurve`                    |
| `availabilityGovernor.snapIsoToGranularity`                   | `availability.snapIsoToGranularity`                   |
| `availabilityGovernor.snapToGranularity`                      | `availability.snapToGranularity`                      |
| `availabilityGovernor.sortBlocksByStart`                      | `availability.sortBlocksByStart`                      |
| `availabilityGovernor.sortEdges`                              | `availability.sortEdges`                              |
| `availabilityGovernor.timeInsideBlock`                        | `availability.timeInsideBlock`                        |
| `availabilityGovernor.validateDateAvailability`               | `availability.validateDateAvailability`               |
| `availabilityGovernor.validateSchedulingProfileFormat`        | `availability.validateSchedulingProfileFormat`        |
| `availabilityGovernor.validateSegments`                       | `availability.validateSegments`                       |
| `availabilityGovernor.venueDayKey`                            | `availability.venueDayKey`                            |
| `availabilityGovernor.venueKey`                               | `availability.venueKey`                               |
