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
