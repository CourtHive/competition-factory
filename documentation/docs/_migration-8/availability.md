<!-- part: availabilityGovernor -->

#### availabilityGovernor

| Old call                                      | Replacement                           | Notes                                                          |
| --------------------------------------------- | ------------------------------------- | -------------------------------------------------------------- |
| `availabilityGovernor.calculateCapacityStats` | `availability.calculateCapacityStats` | Positional arguments: call it directly, not through an engine. |
| `availabilityGovernor.courtKey`               | `availability.courtKey`               | Positional arguments: call it directly, not through an engine. |
| `availabilityGovernor.formatConflicts`        | `availability.formatConflicts`        | Positional arguments: call it directly, not through an engine. |
| `availabilityGovernor.getHighestSeverity`     | `availability.getHighestSeverity`     | Positional arguments: call it directly, not through an engine. |
| `availabilityGovernor.resolveStatus`          | `availability.resolveStatus`          | Positional arguments: call it directly, not through an engine. |

<!-- end generated governor table -->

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
