<!-- part: mocksGovernor -->

<!-- end generated governor table -->

#### mocksGovernor

| Former call                                    | Replacement                                         |
| ---------------------------------------------- | --------------------------------------------------- |
| `mocksGovernor.completeDrawMatchUps`           | `simulationGovernor.completeDrawMatchUps`           |
| `mocksGovernor.generateOutcome`                | `simulationGovernor.generateOutcome`                |
| `mocksGovernor.generateOutcomeFromScoreString` | `simulationGovernor.generateOutcomeFromScoreString` |

In #6768 the replacement methods take the same parameters. Keep seeded calls on `mocksEngine` so `nonRandom` uses the engine’s random source. Tournament engine and execution queue calls keep their existing names.
