<!-- part: availabilityGovernor -->

#### availabilityGovernor

| Old call                                                      | Replacement                                           | Notes                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `availabilityGovernor.applyAvailabilityToTournamentRecord`    | None                                                  | See [its reference](/docs/implementation/scheduling/applyAvailabilityToTournamentRecord). |
| `availabilityGovernor.buildDayRange`                          | `availability.buildDayRange`                          | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.buildEdges`                             | `availability.buildEdges`                             | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.buildSchedulingProfileFromUISelections` | `availability.buildSchedulingProfileFromUISelections` | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.calculateCapacityStats`                 | `availability.calculateCapacityStats`                 | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.calculateCourtHours`                    | `availability.calculateCourtHours`                    | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.clampDragToCollisions`                  | `availability.clampDragToCollisions`                  | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.clampToDayRange`                        | `availability.clampToDayRange`                        | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.compareCapacityCurves`                  | `availability.compareCapacityCurves`                  | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.computePlanItemId`                      | `availability.computePlanItemId`                      | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.courtDayKey`                            | `availability.courtDayKey`                            | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.courtKey`                               | `availability.courtKey`                               | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.createFollowByEvaluator`                | `availability.createFollowByEvaluator`                | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.deriveRailSegments`                     | `availability.deriveRailSegments`                     | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.diffMinutes`                            | `availability.diffMinutes`                            | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.EvaluatorRegistry`                      | None                                                  | See [its reference](/docs/implementation/scheduling/EvaluatorRegistry).                   |
| `availabilityGovernor.extractDay`                             | `availability.extractDay`                             | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.filterCapacityCurve`                    | `availability.filterCapacityCurve`                    | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.findBlocksContainingTime`               | `availability.findBlocksContainingTime`               | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.formatConflicts`                        | `availability.formatConflicts`                        | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.generateCapacityCurve`                  | `availability.generateCapacityCurve`                  | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.getHighestSeverity`                     | `availability.getHighestSeverity`                     | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.groupConflictsBySeverity`               | `availability.groupConflictsBySeverity`               | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.hhmmToMinutes`                          | `availability.hhmmToMinutes`                          | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.intervalsOverlap`                       | `availability.intervalsOverlap`                       | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.iterateDayTicks`                        | `availability.iterateDayTicks`                        | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.mergeAdjacentSegments`                  | `availability.mergeAdjacentSegments`                  | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.mergeOverlappingAvailability`           | `availability.mergeOverlappingAvailability`           | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.minutesToHhmm`                          | `availability.minutesToHhmm`                          | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.overlappingRange`                       | `availability.overlappingRange`                       | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.railsToDateAvailability`                | `availability.railsToDateAvailability`                | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.rangesOverlap`                          | `availability.rangesOverlap`                          | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.resolveCourtId`                         | `availability.resolveCourtId`                         | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.resolveStatus`                          | `availability.resolveStatus`                          | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.resolveVenueId`                         | `availability.resolveVenueId`                         | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.runValidationPipeline`                  | `availability.runValidationPipeline`                  | The same params object.                                                                   |
| `availabilityGovernor.sampleCapacityCurve`                    | `availability.sampleCapacityCurve`                    | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.snapIsoToGranularity`                   | `availability.snapIsoToGranularity`                   | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.snapToGranularity`                      | `availability.snapToGranularity`                      | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.sortBlocksByStart`                      | `availability.sortBlocksByStart`                      | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.sortEdges`                              | `availability.sortEdges`                              | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.timeInsideBlock`                        | `availability.timeInsideBlock`                        | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.validateDateAvailability`               | `availability.validateDateAvailability`               | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.validateSchedulingProfileFormat`        | `availability.validateSchedulingProfileFormat`        | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.validateSegments`                       | `availability.validateSegments`                       | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.venueDayKey`                            | `availability.venueDayKey`                            | Positional arguments: call it directly, not through an engine.                            |
| `availabilityGovernor.venueKey`                               | `availability.venueKey`                               | Positional arguments: call it directly, not through an engine.                            |

<!-- end generated governor table -->

The following governor routes were retired in 8.0.0 (#6773). Import the standalone namespace from the package root.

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
