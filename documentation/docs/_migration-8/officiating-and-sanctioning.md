<!-- part: officiatingGovernor -->

#### officiatingGovernor

| Old call                                                  | Replacement                                             | Notes                   |
| --------------------------------------------------------- | ------------------------------------------------------- | ----------------------- |
| `officiatingGovernor.queryOfficialRecord`                 | `tools.officiating.queryOfficialRecord`                 | The same params object. |
| `officiatingGovernor.validateOfficiatingStatusTransition` | `tools.officiating.validateOfficiatingStatusTransition` | The same params object. |

<!-- end generated governor table -->

#### officiatingGovernor

- Factory 8.0 moves `officiatingGovernor.queryOfficialRecord({ officialRecord })` to `tools.officiating.queryOfficialRecord({ officialRecord })` for reading a supplied official record (#6774).

- Replace `officiatingGovernor.validateOfficiatingStatusTransition` with `tools.officiating.validateOfficiatingStatusTransition`. Pass the same `entityType`, `fromStatus` and `toStatus` in the parameter object.

<!-- part: sanctioningGovernor -->

#### sanctioningGovernor

| Old call                                       | Replacement                                  | Notes                   |
| ---------------------------------------------- | -------------------------------------------- | ----------------------- |
| `sanctioningGovernor.querySanctioningRecord`   | `tools.sanctioning.querySanctioningRecord`   | The same params object. |
| `sanctioningGovernor.validateStatusTransition` | `tools.sanctioning.validateStatusTransition` | The same params object. |

<!-- end generated governor table -->

#### sanctioningGovernor

- Replace `sanctioningGovernor.querySanctioningRecord({ sanctioningRecord })` with `tools.sanctioning.querySanctioningRecord({ sanctioningRecord })`. It returns the supplied record as a copy.

- Replace `sanctioningGovernor.validateStatusTransition` with `tools.sanctioning.validateStatusTransition`. Pass the same `fromStatus` and `toStatus` values to check a proposed sanctioning transition.
