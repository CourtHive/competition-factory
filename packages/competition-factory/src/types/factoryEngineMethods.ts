/**
 * AUTO-GENERATED — do not edit by hand.
 * Source: src/assemblies/engines/sync/assembled.ts + src/assemblies/governors
 * Regenerate: pnpm gen:engine-methods
 * Drift guard:  pnpm check:engine-methods
 */
export type FactoryEngineMethod =
  | 'abandonTournamentMatchUps'
  | 'acceptChallenge'
  | 'activateFromSanctioning'
  | 'addAdditionalSeed'
  | 'addAdHocMatchUps'
  | 'addCertification'
  | 'addCertificationRequirement'
  | 'addCollectionDefinition'
  | 'addCollectionGroup'
  | 'addConflictDeclaration'
  | 'addCourt'
  | 'addCourtGridBooking'
  | 'addCourts'
  | 'addDrawDefinition'
  | 'addDrawDefinitionExtension'
  | 'addDrawDefinitionTimeItem'
  | 'addDrawEntries'
  | 'addDrawOtherId'
  | 'addDynamicRatings'
  | 'addEvaluation'
  | 'addEvaluationPolicy'
  | 'addEvent'
  | 'addEventEntries'
  | 'addEventEntryPairs'
  | 'addEventExtension'
  | 'addEventProposal'
  | 'addEventTimeItem'
  | 'addExtension'
  | 'addFinishingRounds'
  | 'addFlight'
  | 'addGeneratedEvents'
  | 'addGoesTo'
  | 'addIndividualParticipantIds'
  | 'addLadderParticipant'
  | 'addLinkedConsolationStructure'
  | 'addMatchUpCourtOrder'
  | 'addMatchUpEndTime'
  | 'addMatchUpOfficial'
  | 'addMatchUpResumeTime'
  | 'addMatchUpScheduledDate'
  | 'addMatchUpScheduledTime'
  | 'addMatchUpScheduleItems'
  | 'addMatchUpStartTime'
  | 'addMatchUpStopTime'
  | 'addMutationLock'
  | 'addNotes'
  | 'addOnlineResource'
  | 'addParticipant'
  | 'addParticipantExtension'
  | 'addParticipantOtherId'
  | 'addParticipants'
  | 'addParticipantTimeItem'
  | 'addPenalty'
  | 'addPersonOtherId'
  | 'addPersonRequests'
  | 'addPersons'
  | 'addPlayoffStructures'
  | 'addPoint'
  | 'addPracticeRegistration'
  | 'addQualifyingStructure'
  | 'addReviewNote'
  | 'addScheduleScenario'
  | 'addSchedulingProfileRound'
  | 'addSuspension'
  | 'addTimeItem'
  | 'addTournamentExtension'
  | 'addTournamentOtherId'
  | 'addTournamentTimeItem'
  | 'addVenue'
  | 'addVenueOtherId'
  | 'addVoluntaryConsolationStructure'
  | 'adHocPositionSwap'
  | 'aggregateDeciderSetNumber'
  | 'aggregateTieFormats'
  | 'allCompetitionMatchUps'
  | 'allDrawMatchUps'
  | 'allEventMatchUps'
  | 'allocateTeamMatchUpCourts'
  | 'allPlayoffPositionsFilled'
  | 'allTournamentMatchUps'
  | 'alternateDrawPositionAssignment'
  | 'analyzeDraws'
  | 'analyzeMatchUp'
  | 'analyzeScore'
  | 'analyzeSequence'
  | 'analyzeSet'
  | 'analyzeTournament'
  | 'anonymizeTournamentRecord'
  | 'appendGeneratedFlights'
  | 'applyAvailabilityToTournamentRecord'
  | 'applyDerivedRankings'
  | 'applyGeneratedDrawTopology'
  | 'applyLadderMovement'
  | 'applyLineUps'
  | 'applyOutcomes'
  | 'applyScheduleScenario'
  | 'applyTournamentRankingPoints'
  | 'approveApplication'
  | 'assignDrawPosition'
  | 'assignDrawPositionBye'
  | 'assignMatchUpCourt'
  | 'assignMatchUpScorekeeper'
  | 'assignMatchUpSideParticipant'
  | 'assignMatchUpTimekeeper'
  | 'assignMatchUpVenue'
  | 'assignOfficial'
  | 'assignSeedPositions'
  | 'assignTieMatchUpParticipantId'
  | 'attachConsolationStructures'
  | 'attachFlightProfile'
  | 'attachGeneratedLineUps'
  | 'attachPlayoffStructures'
  | 'attachPolicies'
  | 'attachQualifyingStructure'
  | 'attachStructures'
  | 'auditAuthorityServer'
  | 'automatedPlayoffPositioning'
  | 'automatedPositioning'
  | 'autoSeeding'
  | 'buildDayRange'
  | 'buildEdges'
  | 'buildReportContext'
  | 'buildSchedulingProfileFromUISelections'
  | 'bulkMatchUpStatusUpdate'
  | 'bulkRescheduleMatchUps'
  | 'bulkScheduleMatchUps'
  | 'bulkScheduleTournamentMatchUps'
  | 'bulkUpdateCourtAssignments'
  | 'bulkUpdatePublishedEventIds'
  | 'calculateCapacityStats'
  | 'calculateCourtHours'
  | 'calculateMatchStatistics'
  | 'calculateMatchUpMargin'
  | 'calculatePointsTo'
  | 'calculateScheduleTimes'
  | 'calculateWinCriteria'
  | 'cast'
  | 'categoryCanContain'
  | 'checkComplianceDeadlines'
  | 'checkInParticipant'
  | 'checkMatchUpIsComplete'
  | 'checkOutParticipant'
  | 'checkScoreHasValue'
  | 'checkSetIsComplete'
  | 'checkValidEntries'
  | 'clampDragToCollisions'
  | 'clampToDayRange'
  | 'cleanExpiredMutationLocks'
  | 'clearMatchUpSchedule'
  | 'clearScheduledMatchUps'
  | 'closeApplication'
  | 'compareCapacityCurves'
  | 'compareTieFormats'
  | 'competitionScheduleMatchUps'
  | 'completeDrawMatchUps'
  | 'computePlanItemId'
  | 'conditionallyApprove'
  | 'confirmResult'
  | 'copyTournamentRecord'
  | 'courtDayKey'
  | 'courtGridRows'
  | 'courtKey'
  | 'createFollowByEvaluator'
  | 'createGroupParticipant'
  | 'createMatchUp'
  | 'createOfficialRecord'
  | 'createSanctioningRecord'
  | 'createTeamsFromParticipantAttributes'
  | 'createTournamentRecord'
  | 'credits'
  | 'dateAvailabilityToBlocks'
  | 'declineChallenge'
  | 'declineEndorsement'
  | 'deduceMatchUpFormat'
  | 'deleteAdHocMatchUps'
  | 'deleteCourt'
  | 'deleteCourts'
  | 'deleteDrawDefinitions'
  | 'deleteEvents'
  | 'deleteFlightAndFlightDraw'
  | 'deleteFlightProfileAndFlightDraws'
  | 'deleteParticipants'
  | 'deleteVenue'
  | 'deleteVenues'
  | 'deriveRailSegments'
  | 'describeOutcome'
  | 'destroyPairEntries'
  | 'destroyPairEntry'
  | 'devContext'
  | 'diffMinutes'
  | 'disableCourts'
  | 'disableTieAutoCalc'
  | 'disableVenues'
  | 'disputeResult'
  | 'drawMatchUps'
  | 'drawMatic'
  | 'dryRun'
  | 'enableCourts'
  | 'enableTieAutoCalc'
  | 'enableVenues'
  | 'endorseApplication'
  | 'enrichPointHistory'
  | 'EvaluatorRegistry'
  | 'eventMatchUps'
  | 'execute'
  | 'executionQueue'
  | 'explain'
  | 'exportMatchUpJSON'
  | 'extractDay'
  | 'filterCapacityCurve'
  | 'filterMatchUps'
  | 'filterParticipants'
  | 'finalSetGoverns'
  | 'findBlocksContainingTime'
  | 'findDrawDefinition'
  | 'findExtension'
  | 'findMatchUp'
  | 'findMatchUpFormatTiming'
  | 'findParticipant'
  | 'findPolicy'
  | 'findVenue'
  | 'flagComplianceIssues'
  | 'formatConflicts'
  | 'generateAdHocMatchUps'
  | 'generateAdHocRounds'
  | 'generateAmericanoPairings'
  | 'generateAndPopulatePlayoffStructures'
  | 'generateBookings'
  | 'generateCapacityCurve'
  | 'generateConsolationStructure'
  | 'generateCourts'
  | 'generateDrawDefinition'
  | 'generateDrawMaticRound'
  | 'generateDrawStructuresAndLinks'
  | 'generateDrawTypeAndModifyDrawDefinition'
  | 'generateEventsFromTieFormat'
  | 'generateEventWithDraw'
  | 'generateFlightProfile'
  | 'generateLineUps'
  | 'generateMexicanoPairings'
  | 'generateOutcome'
  | 'generateOutcomeFromScoreString'
  | 'generateParticipants'
  | 'generateQualifyingStructure'
  | 'generateRankingList'
  | 'generateReport'
  | 'generateRotatingPartnerRound'
  | 'generateScoreString'
  | 'generateSeason'
  | 'generateSeedingScaleItems'
  | 'generateStatCrew'
  | 'generateSwissRound'
  | 'generateTieMatchUpScore'
  | 'generateTournamentRecord'
  | 'generateVirtualCourts'
  | 'generateVoluntaryConsolation'
  | 'getAdditionalSeedsAllowance'
  | 'getAggregateTeamResults'
  | 'getAllDrawMatchUps'
  | 'getAllEventData'
  | 'getAllowedDrawTypes'
  | 'getAllowedMatchUpFormats'
  | 'getAllStructureMatchUps'
  | 'getApplicableAwardProfileLevels'
  | 'getAppliedPolicies'
  | 'getAssignedParticipantIds'
  | 'getAuditAuthorityServer'
  | 'getAvailableMatchUpsCount'
  | 'getAvailablePlayoffProfiles'
  | 'getAvailableQualifyingTargets'
  | 'getAvailableReports'
  | 'getAvailableTransitions'
  | 'getAwardPoints'
  | 'getAwardProfile'
  | 'getCalendarConflicts'
  | 'getCategoryAgeDetails'
  | 'getChallengeState'
  | 'getCheckedInParticipantIds'
  | 'getCompetitionDateRange'
  | 'getCompetitionFormat'
  | 'getCompetitionLeaderboard'
  | 'getCompetitionMatchUps'
  | 'getCompetitionParticipants'
  | 'getCompetitionParticipantState'
  | 'getCompetitionPenalties'
  | 'getCompetitionPolicy'
  | 'getCompetitionProfile'
  | 'getCompetitionState'
  | 'getCompetitionVenues'
  | 'getCompetitiveProfile'
  | 'getCompleteness'
  | 'getCourtInfo'
  | 'getCourts'
  | 'getDefaultsDrift'
  | 'getDevContext'
  | 'getDraftState'
  | 'getDrawCompleteness'
  | 'getDrawCompositionConstraints'
  | 'getDrawData'
  | 'getDrawDefinitionTimeItem'
  | 'getDrawFit'
  | 'getDrawFitProposals'
  | 'getDrawInconsistencies'
  | 'getDrawParticipantRepresentativeIds'
  | 'getDrawStructures'
  | 'getDrawTypeCoercion'
  | 'getDualIssues'
  | 'getEffectiveRegistrationProfile'
  | 'getEligibleEvents'
  | 'getEligibleTiers'
  | 'getEligibleVoluntaryConsolationParticipants'
  | 'getEntriesAndSeedsCount'
  | 'getEntryFeeRange'
  | 'getEntryStatusOrdinals'
  | 'getEntryStatusReports'
  | 'getEpisodes'
  | 'getEvaluations'
  | 'getEvaluationSummary'
  | 'getEvaluationTemplate'
  | 'getEvent'
  | 'getEventCompleteness'
  | 'getEventData'
  | 'getEventDateIssues'
  | 'getEventEntryFees'
  | 'getEventEntrySpace'
  | 'getEventInconsistencies'
  | 'getEventMatchUpFormatTiming'
  | 'getEventPlayingDates'
  | 'getEventProperties'
  | 'getEventPublishStatus'
  | 'getEventRankingPoints'
  | 'getEvents'
  | 'getEventStructures'
  | 'getEventTimeItem'
  | 'getFeedInQualifyingPositions'
  | 'getFlightProfile'
  | 'getHighestSeverity'
  | 'getHomeParticipantId'
  | 'getIndividualParticipantMergePreview'
  | 'getLadderMovement'
  | 'getLadderOrdering'
  | 'getLadderPolicy'
  | 'getLadderStanding'
  | 'getLapses'
  | 'getLinkedTournamentIds'
  | 'getLoadedFootprint'
  | 'getLuckyDrawRoundStatus'
  | 'getMatchUpCheckInHistory'
  | 'getMatchUpCheckInState'
  | 'getMatchUpCompetitiveProfile'
  | 'getMatchUpContextIds'
  | 'getMatchUpDailyLimits'
  | 'getMatchUpDailyLimitsUpdate'
  | 'getMatchUpDependencies'
  | 'getMatchUpFormat'
  | 'getMatchUpFormatReport'
  | 'getMatchUpFormatTiming'
  | 'getMatchUpFormatTimingUpdate'
  | 'getMatchUpFormatVariance'
  | 'getMatchUpOfficialConflicts'
  | 'getMatchUpParticipantIds'
  | 'getMatchUpRatingDelta'
  | 'getMatchUpReadiness'
  | 'getMatchUpScheduleBounds'
  | 'getMatchUpScheduleDetails'
  | 'getMatchUpsMap'
  | 'getMatchUpsStats'
  | 'getMatchUpsToSchedule'
  | 'getMatchUpType'
  | 'getMatchUpUpset'
  | 'getMaxEntryPosition'
  | 'getMaxSetScore'
  | 'getModifiedMatchUpFormatTiming'
  | 'getMutationLocks'
  | 'getOfficialAssignments'
  | 'getOfficialCertifications'
  | 'getOfficialConflicts'
  | 'getOfficialEligibility'
  | 'getOutcomePipeline'
  | 'getPairedParticipant'
  | 'getParticipantEligibility'
  | 'getParticipantEventDetails'
  | 'getParticipantIdFinishingPositions'
  | 'getParticipantMembership'
  | 'getParticipantPaymentStatus'
  | 'getParticipantPoints'
  | 'getParticipantPresenceHistory'
  | 'getParticipantRest'
  | 'getParticipantResults'
  | 'getParticipants'
  | 'getParticipantScaleItem'
  | 'getParticipantSchedules'
  | 'getParticipantSignedInOnDate'
  | 'getParticipantSignInStatus'
  | 'getParticipantsRest'
  | 'getParticipantsStillSignedInOnDate'
  | 'getParticipantStats'
  | 'getParticipantTimeItem'
  | 'getParticipation'
  | 'getPersonRequests'
  | 'getPolicyDefinitions'
  | 'getPositionAssignments'
  | 'getPositionsPlayedOff'
  | 'getPracticeRegistrations'
  | 'getPredictiveAccuracy'
  | 'getPresenceExpectation'
  | 'getPresenceRules'
  | 'getProfileRounds'
  | 'getPublishState'
  | 'getQualityWinPoints'
  | 'getQuickStats'
  | 'getRandomQualifierList'
  | 'getRegistrationProfile'
  | 'getResultAttestation'
  | 'getRotatingPartnerRoundPreview'
  | 'getRotatingPartnerScoringContract'
  | 'getRotatingPartnerScoringPolicy'
  | 'getRotatingPartnerStandings'
  | 'getRotatingPartnerTallyPolicy'
  | 'getRoundMatchUps'
  | 'getRounds'
  | 'getRoundVisibilityState'
  | 'getSaveDrawDeletions'
  | 'getScaledEntries'
  | 'getScaleValues'
  | 'getScenarioScheduleProjection'
  | 'getScenarioScheduleView'
  | 'getScheduledRoundsDetails'
  | 'getScheduleProjection'
  | 'getScheduleScenario'
  | 'getScheduleScenarios'
  | 'getScheduleScenarioStatus'
  | 'getSchedulingProfile'
  | 'getSchedulingProfileIssues'
  | 'getSchemaWriteMode'
  | 'getScore'
  | 'getScoreboard'
  | 'getSeasonAdvancement'
  | 'getSeasonMovement'
  | 'getSeasonStandings'
  | 'getSeedingThresholds'
  | 'getSeedsCount'
  | 'getSetComplement'
  | 'getSetScoreString'
  | 'getStampScope'
  | 'getState'
  | 'getStatusHistory'
  | 'getStructureCompleteness'
  | 'getStructureData'
  | 'getStructureInconsistencies'
  | 'getStructureReports'
  | 'getStructureSeedAssignments'
  | 'getSwissChart'
  | 'getSwissStandings'
  | 'getTally'
  | 'getTeamLineUp'
  | 'getTiebreakComplement'
  | 'getTieFormat'
  | 'getTierMovement'
  | 'getTimeItem'
  | 'getTournament'
  | 'getTournamentActionableMatchUps'
  | 'getTournamentCalendarEntry'
  | 'getTournamentCompleteness'
  | 'getTournamentId'
  | 'getTournamentIds'
  | 'getTournamentInconsistencies'
  | 'getTournamentInfo'
  | 'getTournamentPenalties'
  | 'getTournamentPersons'
  | 'getTournamentPointAwards'
  | 'getTournamentPoints'
  | 'getTournamentPublishStatus'
  | 'getTournamentStructures'
  | 'getTournamentTimeItem'
  | 'getTournamentTimeZone'
  | 'getTournamentVisibleFrom'
  | 'getValidGroupSizes'
  | 'getVenueData'
  | 'getVenuesAndCourts'
  | 'getVenuesReport'
  | 'getVenueTransits'
  | 'getWinner'
  | 'groupByMatch'
  | 'groupConflictsBySeverity'
  | 'hasLuckyRounds'
  | 'hhmmToMinutes'
  | 'hydrateTournamentRecord'
  | 'importMethods'
  | 'inferServeSide'
  | 'initializeCompetitionState'
  | 'initializeDraft'
  | 'inspect'
  | 'intervalsOverlap'
  | 'isAdHoc'
  | 'isAdHocType'
  | 'isAggregateFormat'
  | 'isChallengeInRange'
  | 'isComplete'
  | 'isCompletedStructure'
  | 'isEmbargoed'
  | 'isIndeterminateFee'
  | 'isLadder'
  | 'isScheduleLocked'
  | 'issueChallenge'
  | 'isTournamentPublished'
  | 'isTournamentVisible'
  | 'isValid'
  | 'isValidForQualifying'
  | 'isValidMatchUpFormat'
  | 'isValidSeedPosition'
  | 'isVisiblyPublished'
  | 'iterateDayTicks'
  | 'keyValueScore'
  | 'linkTournaments'
  | 'loadedFootprint'
  | 'luckyDrawAdvancement'
  | 'luckyLoserDrawPositionAssignment'
  | 'matchUpActions'
  | 'matchUpScheduleChange'
  | 'matchUpScheduleLocked'
  | 'mcpValidator'
  | 'meetCondition'
  | 'mergeAdjacentSegments'
  | 'mergeFacilitySchedule'
  | 'mergeIndividualParticipants'
  | 'mergeOverlappingAvailability'
  | 'mergeParticipants'
  | 'migrateTournamentRecord'
  | 'mintCollectionIds'
  | 'minutesToHhmm'
  | 'modifyCertification'
  | 'modifyCollectionDefinition'
  | 'modifyCourt'
  | 'modifyCourtAvailability'
  | 'modifyDrawDefinition'
  | 'modifyDrawName'
  | 'modifyEntriesStatus'
  | 'modifyEvaluation'
  | 'modifyEvent'
  | 'modifyEventEntries'
  | 'modifyEventMatchUpFormatTiming'
  | 'modifyIndividualParticipantIds'
  | 'modifyMatchUpFormatTiming'
  | 'modifyPairAssignment'
  | 'modifyParticipant'
  | 'modifyParticipantName'
  | 'modifyParticipantOtherName'
  | 'modifyParticipantsPaymentStatus'
  | 'modifyParticipantsSignInStatus'
  | 'modifyPenalty'
  | 'modifyPersonRequests'
  | 'modifySeedAssignment'
  | 'modifyTieFormat'
  | 'modifyTournamentRecord'
  | 'modifyVenue'
  | 'newTournamentRecord'
  | 'off'
  | 'on'
  | 'once'
  | 'openProposalRegistration'
  | 'orderCollectionDefinitions'
  | 'outcomePipeline'
  | 'overlappingRange'
  | 'parse'
  | 'parseCSV'
  | 'parseMatchUpFormat'
  | 'parseMCPPoint'
  | 'parseScoreString'
  | 'participantScaleItem'
  | 'participantScheduledMatchUps'
  | 'pbpValidator'
  | 'planNextPeriod'
  | 'pointParser'
  | 'positionActions'
  | 'predictDrawCompetitiveBands'
  | 'predictMatchUpCompetitiveBands'
  | 'proAutoSchedule'
  | 'processCompetitionMatchUp'
  | 'processCompetitionRound'
  | 'proColumnResolve'
  | 'proConflicts'
  | 'projectMatchUpsFinish'
  | 'promoteAlternate'
  | 'promoteAlternates'
  | 'proposeAmendment'
  | 'pruneDrawDefinition'
  | 'publicFindCourt'
  | 'publicFindVenue'
  | 'publishEvent'
  | 'publishEventSeeding'
  | 'publishOrderOfPlay'
  | 'publishParticipants'
  | 'publishTournamentInfo'
  | 'qualifierDrawPositionAssignment'
  | 'qualifierProgression'
  | 'queryOfficialRecord'
  | 'querySanctioningRecord'
  | 'railsToDateAvailability'
  | 'rangesOverlap'
  | 'rebaseScheduleScenario'
  | 'refreshEventDrawOrder'
  | 'refreshLadderRatings'
  | 'regenerateParticipantNames'
  | 'rejectApplication'
  | 'remapDrawDefinitionMatchUpIds'
  | 'removeCertification'
  | 'removeCollectionDefinition'
  | 'removeCollectionGroup'
  | 'removeCompetitionProfile'
  | 'removeConflictDeclaration'
  | 'removeCourtGridBooking'
  | 'removeDelegatedOutcome'
  | 'removeDrawDefinitionExtension'
  | 'removeDrawEntries'
  | 'removeDrawPositionAssignment'
  | 'removeEvaluation'
  | 'removeEventEntries'
  | 'removeEventExtension'
  | 'removeEventMatchUpFormatTiming'
  | 'removeEventProposal'
  | 'removeExtension'
  | 'removeIndividualParticipantIds'
  | 'removeLadderParticipant'
  | 'removeMatchUpCourtAssignment'
  | 'removeMatchUpOutcome'
  | 'removeMatchUpScorekeeper'
  | 'removeMatchUpSideParticipant'
  | 'removeMatchUpTimekeeper'
  | 'removeMutationLock'
  | 'removeNotes'
  | 'removeOfficialAssignment'
  | 'removeOnlineResource'
  | 'removeOrphanedTieFormats'
  | 'removeParticipantExtension'
  | 'removeParticipantIdsFromAllTeams'
  | 'removePenalty'
  | 'removePersonRequests'
  | 'removePolicy'
  | 'removePracticeRegistration'
  | 'removeRatings'
  | 'removeRoundMatchUps'
  | 'removeScaleValues'
  | 'removeScheduleScenario'
  | 'removeSeededParticipant'
  | 'removeSeeding'
  | 'removeStageEntries'
  | 'removeStructure'
  | 'removeSuspension'
  | 'removeTieMatchUpParticipantId'
  | 'removeTournamentExtension'
  | 'removeTournamentRecord'
  | 'removeUnlinkedTournamentRecords'
  | 'removeVenueTransit'
  | 'renameStructures'
  | 'reorderUpcomingMatchUps'
  | 'repairMalformedLink'
  | 'repairMalformedLinks'
  | 'repairScore'
  | 'replaceTieMatchUpParticipantId'
  | 'requestEndorsement'
  | 'requestModification'
  | 'reset'
  | 'resetAdHocMatchUps'
  | 'resetCompetitionState'
  | 'resetDrawDefinition'
  | 'resetMatchUpLineUps'
  | 'resetQualifyingStructure'
  | 'resetScorecard'
  | 'resetStructure'
  | 'resetTieFormat'
  | 'resetVoluntaryConsolationStructure'
  | 'resolveCourtId'
  | 'resolveDraftPositions'
  | 'resolveEntryFee'
  | 'resolveHomeParticipantId'
  | 'resolveMergedParticipantId'
  | 'resolvePointValue'
  | 'resolveStatus'
  | 'resolveVenueId'
  | 'retainScoreForFormat'
  | 'reverseScore'
  | 'reviewAmendment'
  | 'reviewApplication'
  | 'runValidationPipeline'
  | 'sampleCapacityCurve'
  | 'saveDrawDeletions'
  | 'scaledTeamAssignment'
  | 'scheduleMatchUps'
  | 'scheduleProfileGrid'
  | 'scheduleProfileRounds'
  | 'schemaWriteMode'
  | 'ScoringEngine'
  | 'seedWithdrawalCascade'
  | 'setClock'
  | 'setCompetitionClock'
  | 'setCompetitionProfile'
  | 'setDelegatedOutcome'
  | 'setDrawOtherIds'
  | 'setDrawParticipantRepresentativeIds'
  | 'setDrawPositionPreferences'
  | 'setEntryPosition'
  | 'setEntryPositions'
  | 'setEntryQualifyingPath'
  | 'setEventDates'
  | 'setEventDisplay'
  | 'setEventEndDate'
  | 'setEventStartDate'
  | 'setMatchUpCalledAt'
  | 'setMatchUpDailyLimits'
  | 'setMatchUpFormat'
  | 'setMatchUpHomeParticipantId'
  | 'setMatchUpNotes'
  | 'setMatchUpScheduleLock'
  | 'setMatchUpState'
  | 'setMatchUpStatus'
  | 'setOrderOfFinish'
  | 'setParticipantCheckInState'
  | 'setParticipantScaleItem'
  | 'setParticipantScaleItems'
  | 'setPositionAssignments'
  | 'setPracticeDefaultCapacity'
  | 'setRandomSource'
  | 'setRegistrationProfile'
  | 'setRotatingPartnerScoring'
  | 'setSanctionConstraints'
  | 'setSchedulingProfile'
  | 'setState'
  | 'setStructureOrder'
  | 'setSubOrder'
  | 'settleRotatingPartnerResult'
  | 'setTournamentCategories'
  | 'setTournamentDates'
  | 'setTournamentEndDate'
  | 'setTournamentId'
  | 'setTournamentLocalTimeZone'
  | 'setTournamentName'
  | 'setTournamentNotes'
  | 'setTournamentOtherIds'
  | 'setTournamentRecord'
  | 'setTournamentStartDate'
  | 'setTournamentStatus'
  | 'setTournamentTier'
  | 'setVenueTransit'
  | 'setVenueTransits'
  | 'shiftAdHocRounds'
  | 'shotParser'
  | 'shotSplitter'
  | 'snapIsoToGranularity'
  | 'snapToGranularity'
  | 'sortBlocksByStart'
  | 'sortEdges'
  | 'stampScope'
  | 'stringify'
  | 'stringifyMatchUpFormat'
  | 'submitApplication'
  | 'submitComplianceItem'
  | 'submitResult'
  | 'substituteParticipant'
  | 'suggestFormatPlans'
  | 'swapAdHocRounds'
  | 'swapDrawPositionAssignments'
  | 'tallyParticipantResults'
  | 'tieFormatGenderValidityCheck'
  | 'timeInsideBlock'
  | 'todsAvailabilityToBlocks'
  | 'toggleParticipantCheckInState'
  | 'toStatObjects'
  | 'tournamentMatchUps'
  | 'transitionAssignmentStatus'
  | 'transitionCertificationStatus'
  | 'transitionEvaluationStatus'
  | 'transitionToPostEvent'
  | 'unlinkTournament'
  | 'unlinkTournaments'
  | 'unPublishEvent'
  | 'unPublishEventSeeding'
  | 'unPublishOrderOfPlay'
  | 'unPublishParticipants'
  | 'unPublishTournamentInfo'
  | 'updateDrawIdsOrder'
  | 'updateEventProposal'
  | 'updateParticipantResults'
  | 'updatePracticeRegistration'
  | 'updateProposal'
  | 'updateScheduleScenario'
  | 'updateTeamLineUp'
  | 'updateTieMatchUpScore'
  | 'validateCategory'
  | 'validateCertification'
  | 'validateCollectionDefinition'
  | 'validateDateAvailability'
  | 'validateLineUp'
  | 'validateMatchUp'
  | 'validateMatchUpFormat'
  | 'validateMatchUpScore'
  | 'validateMCPMatch'
  | 'validateOfficiatingStatusTransition'
  | 'validatePlayoffGroups'
  | 'validatePresenceAttribution'
  | 'validateProposal'
  | 'validateScheduleScenario'
  | 'validateSchedulingProfile'
  | 'validateSchedulingProfileFormat'
  | 'validateScore'
  | 'validateSeason'
  | 'validateSegments'
  | 'validateSet'
  | 'validateSetScore'
  | 'validateStatusTransition'
  | 'validateTieFormat'
  | 'validMatchUp'
  | 'validMatchUps'
  | 'venueDayKey'
  | 'venueKey'
  | 'verifyComplianceItem'
  | 'version'
  | 'waitFor'
  | 'waiveComplianceItem'
  | 'withdrawApplication'
  | 'withdrawParticipantAtDrawPosition';

export const FACTORY_ENGINE_METHODS: readonly FactoryEngineMethod[] = [
  'abandonTournamentMatchUps',
  'acceptChallenge',
  'activateFromSanctioning',
  'addAdditionalSeed',
  'addAdHocMatchUps',
  'addCertification',
  'addCertificationRequirement',
  'addCollectionDefinition',
  'addCollectionGroup',
  'addConflictDeclaration',
  'addCourt',
  'addCourtGridBooking',
  'addCourts',
  'addDrawDefinition',
  'addDrawDefinitionExtension',
  'addDrawDefinitionTimeItem',
  'addDrawEntries',
  'addDrawOtherId',
  'addDynamicRatings',
  'addEvaluation',
  'addEvaluationPolicy',
  'addEvent',
  'addEventEntries',
  'addEventEntryPairs',
  'addEventExtension',
  'addEventProposal',
  'addEventTimeItem',
  'addExtension',
  'addFinishingRounds',
  'addFlight',
  'addGeneratedEvents',
  'addGoesTo',
  'addIndividualParticipantIds',
  'addLadderParticipant',
  'addLinkedConsolationStructure',
  'addMatchUpCourtOrder',
  'addMatchUpEndTime',
  'addMatchUpOfficial',
  'addMatchUpResumeTime',
  'addMatchUpScheduledDate',
  'addMatchUpScheduledTime',
  'addMatchUpScheduleItems',
  'addMatchUpStartTime',
  'addMatchUpStopTime',
  'addMutationLock',
  'addNotes',
  'addOnlineResource',
  'addParticipant',
  'addParticipantExtension',
  'addParticipantOtherId',
  'addParticipants',
  'addParticipantTimeItem',
  'addPenalty',
  'addPersonOtherId',
  'addPersonRequests',
  'addPersons',
  'addPlayoffStructures',
  'addPoint',
  'addPracticeRegistration',
  'addQualifyingStructure',
  'addReviewNote',
  'addScheduleScenario',
  'addSchedulingProfileRound',
  'addSuspension',
  'addTimeItem',
  'addTournamentExtension',
  'addTournamentOtherId',
  'addTournamentTimeItem',
  'addVenue',
  'addVenueOtherId',
  'addVoluntaryConsolationStructure',
  'adHocPositionSwap',
  'aggregateDeciderSetNumber',
  'aggregateTieFormats',
  'allCompetitionMatchUps',
  'allDrawMatchUps',
  'allEventMatchUps',
  'allocateTeamMatchUpCourts',
  'allPlayoffPositionsFilled',
  'allTournamentMatchUps',
  'alternateDrawPositionAssignment',
  'analyzeDraws',
  'analyzeMatchUp',
  'analyzeScore',
  'analyzeSequence',
  'analyzeSet',
  'analyzeTournament',
  'anonymizeTournamentRecord',
  'appendGeneratedFlights',
  'applyAvailabilityToTournamentRecord',
  'applyDerivedRankings',
  'applyGeneratedDrawTopology',
  'applyLadderMovement',
  'applyLineUps',
  'applyOutcomes',
  'applyScheduleScenario',
  'applyTournamentRankingPoints',
  'approveApplication',
  'assignDrawPosition',
  'assignDrawPositionBye',
  'assignMatchUpCourt',
  'assignMatchUpScorekeeper',
  'assignMatchUpSideParticipant',
  'assignMatchUpTimekeeper',
  'assignMatchUpVenue',
  'assignOfficial',
  'assignSeedPositions',
  'assignTieMatchUpParticipantId',
  'attachConsolationStructures',
  'attachFlightProfile',
  'attachGeneratedLineUps',
  'attachPlayoffStructures',
  'attachPolicies',
  'attachQualifyingStructure',
  'attachStructures',
  'auditAuthorityServer',
  'automatedPlayoffPositioning',
  'automatedPositioning',
  'autoSeeding',
  'buildDayRange',
  'buildEdges',
  'buildReportContext',
  'buildSchedulingProfileFromUISelections',
  'bulkMatchUpStatusUpdate',
  'bulkRescheduleMatchUps',
  'bulkScheduleMatchUps',
  'bulkScheduleTournamentMatchUps',
  'bulkUpdateCourtAssignments',
  'bulkUpdatePublishedEventIds',
  'calculateCapacityStats',
  'calculateCourtHours',
  'calculateMatchStatistics',
  'calculateMatchUpMargin',
  'calculatePointsTo',
  'calculateScheduleTimes',
  'calculateWinCriteria',
  'cast',
  'categoryCanContain',
  'checkComplianceDeadlines',
  'checkInParticipant',
  'checkMatchUpIsComplete',
  'checkOutParticipant',
  'checkScoreHasValue',
  'checkSetIsComplete',
  'checkValidEntries',
  'clampDragToCollisions',
  'clampToDayRange',
  'cleanExpiredMutationLocks',
  'clearMatchUpSchedule',
  'clearScheduledMatchUps',
  'closeApplication',
  'compareCapacityCurves',
  'compareTieFormats',
  'competitionScheduleMatchUps',
  'completeDrawMatchUps',
  'computePlanItemId',
  'conditionallyApprove',
  'confirmResult',
  'copyTournamentRecord',
  'courtDayKey',
  'courtGridRows',
  'courtKey',
  'createFollowByEvaluator',
  'createGroupParticipant',
  'createMatchUp',
  'createOfficialRecord',
  'createSanctioningRecord',
  'createTeamsFromParticipantAttributes',
  'createTournamentRecord',
  'credits',
  'dateAvailabilityToBlocks',
  'declineChallenge',
  'declineEndorsement',
  'deduceMatchUpFormat',
  'deleteAdHocMatchUps',
  'deleteCourt',
  'deleteCourts',
  'deleteDrawDefinitions',
  'deleteEvents',
  'deleteFlightAndFlightDraw',
  'deleteFlightProfileAndFlightDraws',
  'deleteParticipants',
  'deleteVenue',
  'deleteVenues',
  'deriveRailSegments',
  'describeOutcome',
  'destroyPairEntries',
  'destroyPairEntry',
  'devContext',
  'diffMinutes',
  'disableCourts',
  'disableTieAutoCalc',
  'disableVenues',
  'disputeResult',
  'drawMatchUps',
  'drawMatic',
  'dryRun',
  'enableCourts',
  'enableTieAutoCalc',
  'enableVenues',
  'endorseApplication',
  'enrichPointHistory',
  'EvaluatorRegistry',
  'eventMatchUps',
  'execute',
  'executionQueue',
  'explain',
  'exportMatchUpJSON',
  'extractDay',
  'filterCapacityCurve',
  'filterMatchUps',
  'filterParticipants',
  'finalSetGoverns',
  'findBlocksContainingTime',
  'findDrawDefinition',
  'findExtension',
  'findMatchUp',
  'findMatchUpFormatTiming',
  'findParticipant',
  'findPolicy',
  'findVenue',
  'flagComplianceIssues',
  'formatConflicts',
  'generateAdHocMatchUps',
  'generateAdHocRounds',
  'generateAmericanoPairings',
  'generateAndPopulatePlayoffStructures',
  'generateBookings',
  'generateCapacityCurve',
  'generateConsolationStructure',
  'generateCourts',
  'generateDrawDefinition',
  'generateDrawMaticRound',
  'generateDrawStructuresAndLinks',
  'generateDrawTypeAndModifyDrawDefinition',
  'generateEventsFromTieFormat',
  'generateEventWithDraw',
  'generateFlightProfile',
  'generateLineUps',
  'generateMexicanoPairings',
  'generateOutcome',
  'generateOutcomeFromScoreString',
  'generateParticipants',
  'generateQualifyingStructure',
  'generateRankingList',
  'generateReport',
  'generateRotatingPartnerRound',
  'generateScoreString',
  'generateSeason',
  'generateSeedingScaleItems',
  'generateStatCrew',
  'generateSwissRound',
  'generateTieMatchUpScore',
  'generateTournamentRecord',
  'generateVirtualCourts',
  'generateVoluntaryConsolation',
  'getAdditionalSeedsAllowance',
  'getAggregateTeamResults',
  'getAllDrawMatchUps',
  'getAllEventData',
  'getAllowedDrawTypes',
  'getAllowedMatchUpFormats',
  'getAllStructureMatchUps',
  'getApplicableAwardProfileLevels',
  'getAppliedPolicies',
  'getAssignedParticipantIds',
  'getAuditAuthorityServer',
  'getAvailableMatchUpsCount',
  'getAvailablePlayoffProfiles',
  'getAvailableQualifyingTargets',
  'getAvailableReports',
  'getAvailableTransitions',
  'getAwardPoints',
  'getAwardProfile',
  'getCalendarConflicts',
  'getCategoryAgeDetails',
  'getChallengeState',
  'getCheckedInParticipantIds',
  'getCompetitionDateRange',
  'getCompetitionFormat',
  'getCompetitionLeaderboard',
  'getCompetitionMatchUps',
  'getCompetitionParticipants',
  'getCompetitionParticipantState',
  'getCompetitionPenalties',
  'getCompetitionPolicy',
  'getCompetitionProfile',
  'getCompetitionState',
  'getCompetitionVenues',
  'getCompetitiveProfile',
  'getCompleteness',
  'getCourtInfo',
  'getCourts',
  'getDefaultsDrift',
  'getDevContext',
  'getDraftState',
  'getDrawCompleteness',
  'getDrawCompositionConstraints',
  'getDrawData',
  'getDrawDefinitionTimeItem',
  'getDrawFit',
  'getDrawFitProposals',
  'getDrawInconsistencies',
  'getDrawParticipantRepresentativeIds',
  'getDrawStructures',
  'getDrawTypeCoercion',
  'getDualIssues',
  'getEffectiveRegistrationProfile',
  'getEligibleEvents',
  'getEligibleTiers',
  'getEligibleVoluntaryConsolationParticipants',
  'getEntriesAndSeedsCount',
  'getEntryFeeRange',
  'getEntryStatusOrdinals',
  'getEntryStatusReports',
  'getEpisodes',
  'getEvaluations',
  'getEvaluationSummary',
  'getEvaluationTemplate',
  'getEvent',
  'getEventCompleteness',
  'getEventData',
  'getEventDateIssues',
  'getEventEntryFees',
  'getEventEntrySpace',
  'getEventInconsistencies',
  'getEventMatchUpFormatTiming',
  'getEventPlayingDates',
  'getEventProperties',
  'getEventPublishStatus',
  'getEventRankingPoints',
  'getEvents',
  'getEventStructures',
  'getEventTimeItem',
  'getFeedInQualifyingPositions',
  'getFlightProfile',
  'getHighestSeverity',
  'getHomeParticipantId',
  'getIndividualParticipantMergePreview',
  'getLadderMovement',
  'getLadderOrdering',
  'getLadderPolicy',
  'getLadderStanding',
  'getLapses',
  'getLinkedTournamentIds',
  'getLoadedFootprint',
  'getLuckyDrawRoundStatus',
  'getMatchUpCheckInHistory',
  'getMatchUpCheckInState',
  'getMatchUpCompetitiveProfile',
  'getMatchUpContextIds',
  'getMatchUpDailyLimits',
  'getMatchUpDailyLimitsUpdate',
  'getMatchUpDependencies',
  'getMatchUpFormat',
  'getMatchUpFormatReport',
  'getMatchUpFormatTiming',
  'getMatchUpFormatTimingUpdate',
  'getMatchUpFormatVariance',
  'getMatchUpOfficialConflicts',
  'getMatchUpParticipantIds',
  'getMatchUpRatingDelta',
  'getMatchUpReadiness',
  'getMatchUpScheduleBounds',
  'getMatchUpScheduleDetails',
  'getMatchUpsMap',
  'getMatchUpsStats',
  'getMatchUpsToSchedule',
  'getMatchUpType',
  'getMatchUpUpset',
  'getMaxEntryPosition',
  'getMaxSetScore',
  'getModifiedMatchUpFormatTiming',
  'getMutationLocks',
  'getOfficialAssignments',
  'getOfficialCertifications',
  'getOfficialConflicts',
  'getOfficialEligibility',
  'getOutcomePipeline',
  'getPairedParticipant',
  'getParticipantEligibility',
  'getParticipantEventDetails',
  'getParticipantIdFinishingPositions',
  'getParticipantMembership',
  'getParticipantPaymentStatus',
  'getParticipantPoints',
  'getParticipantPresenceHistory',
  'getParticipantRest',
  'getParticipantResults',
  'getParticipants',
  'getParticipantScaleItem',
  'getParticipantSchedules',
  'getParticipantSignedInOnDate',
  'getParticipantSignInStatus',
  'getParticipantsRest',
  'getParticipantsStillSignedInOnDate',
  'getParticipantStats',
  'getParticipantTimeItem',
  'getParticipation',
  'getPersonRequests',
  'getPolicyDefinitions',
  'getPositionAssignments',
  'getPositionsPlayedOff',
  'getPracticeRegistrations',
  'getPredictiveAccuracy',
  'getPresenceExpectation',
  'getPresenceRules',
  'getProfileRounds',
  'getPublishState',
  'getQualityWinPoints',
  'getQuickStats',
  'getRandomQualifierList',
  'getRegistrationProfile',
  'getResultAttestation',
  'getRotatingPartnerRoundPreview',
  'getRotatingPartnerScoringContract',
  'getRotatingPartnerScoringPolicy',
  'getRotatingPartnerStandings',
  'getRotatingPartnerTallyPolicy',
  'getRoundMatchUps',
  'getRounds',
  'getRoundVisibilityState',
  'getSaveDrawDeletions',
  'getScaledEntries',
  'getScaleValues',
  'getScenarioScheduleProjection',
  'getScenarioScheduleView',
  'getScheduledRoundsDetails',
  'getScheduleProjection',
  'getScheduleScenario',
  'getScheduleScenarios',
  'getScheduleScenarioStatus',
  'getSchedulingProfile',
  'getSchedulingProfileIssues',
  'getSchemaWriteMode',
  'getScore',
  'getScoreboard',
  'getSeasonAdvancement',
  'getSeasonMovement',
  'getSeasonStandings',
  'getSeedingThresholds',
  'getSeedsCount',
  'getSetComplement',
  'getSetScoreString',
  'getStampScope',
  'getState',
  'getStatusHistory',
  'getStructureCompleteness',
  'getStructureData',
  'getStructureInconsistencies',
  'getStructureReports',
  'getStructureSeedAssignments',
  'getSwissChart',
  'getSwissStandings',
  'getTally',
  'getTeamLineUp',
  'getTiebreakComplement',
  'getTieFormat',
  'getTierMovement',
  'getTimeItem',
  'getTournament',
  'getTournamentActionableMatchUps',
  'getTournamentCalendarEntry',
  'getTournamentCompleteness',
  'getTournamentId',
  'getTournamentIds',
  'getTournamentInconsistencies',
  'getTournamentInfo',
  'getTournamentPenalties',
  'getTournamentPersons',
  'getTournamentPointAwards',
  'getTournamentPoints',
  'getTournamentPublishStatus',
  'getTournamentStructures',
  'getTournamentTimeItem',
  'getTournamentTimeZone',
  'getTournamentVisibleFrom',
  'getValidGroupSizes',
  'getVenueData',
  'getVenuesAndCourts',
  'getVenuesReport',
  'getVenueTransits',
  'getWinner',
  'groupByMatch',
  'groupConflictsBySeverity',
  'hasLuckyRounds',
  'hhmmToMinutes',
  'hydrateTournamentRecord',
  'importMethods',
  'inferServeSide',
  'initializeCompetitionState',
  'initializeDraft',
  'inspect',
  'intervalsOverlap',
  'isAdHoc',
  'isAdHocType',
  'isAggregateFormat',
  'isChallengeInRange',
  'isComplete',
  'isCompletedStructure',
  'isEmbargoed',
  'isIndeterminateFee',
  'isLadder',
  'isScheduleLocked',
  'issueChallenge',
  'isTournamentPublished',
  'isTournamentVisible',
  'isValid',
  'isValidForQualifying',
  'isValidMatchUpFormat',
  'isValidSeedPosition',
  'isVisiblyPublished',
  'iterateDayTicks',
  'keyValueScore',
  'linkTournaments',
  'loadedFootprint',
  'luckyDrawAdvancement',
  'luckyLoserDrawPositionAssignment',
  'matchUpActions',
  'matchUpScheduleChange',
  'matchUpScheduleLocked',
  'mcpValidator',
  'meetCondition',
  'mergeAdjacentSegments',
  'mergeFacilitySchedule',
  'mergeIndividualParticipants',
  'mergeOverlappingAvailability',
  'mergeParticipants',
  'migrateTournamentRecord',
  'mintCollectionIds',
  'minutesToHhmm',
  'modifyCertification',
  'modifyCollectionDefinition',
  'modifyCourt',
  'modifyCourtAvailability',
  'modifyDrawDefinition',
  'modifyDrawName',
  'modifyEntriesStatus',
  'modifyEvaluation',
  'modifyEvent',
  'modifyEventEntries',
  'modifyEventMatchUpFormatTiming',
  'modifyIndividualParticipantIds',
  'modifyMatchUpFormatTiming',
  'modifyPairAssignment',
  'modifyParticipant',
  'modifyParticipantName',
  'modifyParticipantOtherName',
  'modifyParticipantsPaymentStatus',
  'modifyParticipantsSignInStatus',
  'modifyPenalty',
  'modifyPersonRequests',
  'modifySeedAssignment',
  'modifyTieFormat',
  'modifyTournamentRecord',
  'modifyVenue',
  'newTournamentRecord',
  'off',
  'on',
  'once',
  'openProposalRegistration',
  'orderCollectionDefinitions',
  'outcomePipeline',
  'overlappingRange',
  'parse',
  'parseCSV',
  'parseMatchUpFormat',
  'parseMCPPoint',
  'parseScoreString',
  'participantScaleItem',
  'participantScheduledMatchUps',
  'pbpValidator',
  'planNextPeriod',
  'pointParser',
  'positionActions',
  'predictDrawCompetitiveBands',
  'predictMatchUpCompetitiveBands',
  'proAutoSchedule',
  'processCompetitionMatchUp',
  'processCompetitionRound',
  'proColumnResolve',
  'proConflicts',
  'projectMatchUpsFinish',
  'promoteAlternate',
  'promoteAlternates',
  'proposeAmendment',
  'pruneDrawDefinition',
  'publicFindCourt',
  'publicFindVenue',
  'publishEvent',
  'publishEventSeeding',
  'publishOrderOfPlay',
  'publishParticipants',
  'publishTournamentInfo',
  'qualifierDrawPositionAssignment',
  'qualifierProgression',
  'queryOfficialRecord',
  'querySanctioningRecord',
  'railsToDateAvailability',
  'rangesOverlap',
  'rebaseScheduleScenario',
  'refreshEventDrawOrder',
  'refreshLadderRatings',
  'regenerateParticipantNames',
  'rejectApplication',
  'remapDrawDefinitionMatchUpIds',
  'removeCertification',
  'removeCollectionDefinition',
  'removeCollectionGroup',
  'removeCompetitionProfile',
  'removeConflictDeclaration',
  'removeCourtGridBooking',
  'removeDelegatedOutcome',
  'removeDrawDefinitionExtension',
  'removeDrawEntries',
  'removeDrawPositionAssignment',
  'removeEvaluation',
  'removeEventEntries',
  'removeEventExtension',
  'removeEventMatchUpFormatTiming',
  'removeEventProposal',
  'removeExtension',
  'removeIndividualParticipantIds',
  'removeLadderParticipant',
  'removeMatchUpCourtAssignment',
  'removeMatchUpOutcome',
  'removeMatchUpScorekeeper',
  'removeMatchUpSideParticipant',
  'removeMatchUpTimekeeper',
  'removeMutationLock',
  'removeNotes',
  'removeOfficialAssignment',
  'removeOnlineResource',
  'removeOrphanedTieFormats',
  'removeParticipantExtension',
  'removeParticipantIdsFromAllTeams',
  'removePenalty',
  'removePersonRequests',
  'removePolicy',
  'removePracticeRegistration',
  'removeRatings',
  'removeRoundMatchUps',
  'removeScaleValues',
  'removeScheduleScenario',
  'removeSeededParticipant',
  'removeSeeding',
  'removeStageEntries',
  'removeStructure',
  'removeSuspension',
  'removeTieMatchUpParticipantId',
  'removeTournamentExtension',
  'removeTournamentRecord',
  'removeUnlinkedTournamentRecords',
  'removeVenueTransit',
  'renameStructures',
  'reorderUpcomingMatchUps',
  'repairMalformedLink',
  'repairMalformedLinks',
  'repairScore',
  'replaceTieMatchUpParticipantId',
  'requestEndorsement',
  'requestModification',
  'reset',
  'resetAdHocMatchUps',
  'resetCompetitionState',
  'resetDrawDefinition',
  'resetMatchUpLineUps',
  'resetQualifyingStructure',
  'resetScorecard',
  'resetStructure',
  'resetTieFormat',
  'resetVoluntaryConsolationStructure',
  'resolveCourtId',
  'resolveDraftPositions',
  'resolveEntryFee',
  'resolveHomeParticipantId',
  'resolveMergedParticipantId',
  'resolvePointValue',
  'resolveStatus',
  'resolveVenueId',
  'retainScoreForFormat',
  'reverseScore',
  'reviewAmendment',
  'reviewApplication',
  'runValidationPipeline',
  'sampleCapacityCurve',
  'saveDrawDeletions',
  'scaledTeamAssignment',
  'scheduleMatchUps',
  'scheduleProfileGrid',
  'scheduleProfileRounds',
  'schemaWriteMode',
  'ScoringEngine',
  'seedWithdrawalCascade',
  'setClock',
  'setCompetitionClock',
  'setCompetitionProfile',
  'setDelegatedOutcome',
  'setDrawOtherIds',
  'setDrawParticipantRepresentativeIds',
  'setDrawPositionPreferences',
  'setEntryPosition',
  'setEntryPositions',
  'setEntryQualifyingPath',
  'setEventDates',
  'setEventDisplay',
  'setEventEndDate',
  'setEventStartDate',
  'setMatchUpCalledAt',
  'setMatchUpDailyLimits',
  'setMatchUpFormat',
  'setMatchUpHomeParticipantId',
  'setMatchUpNotes',
  'setMatchUpScheduleLock',
  'setMatchUpState',
  'setMatchUpStatus',
  'setOrderOfFinish',
  'setParticipantCheckInState',
  'setParticipantScaleItem',
  'setParticipantScaleItems',
  'setPositionAssignments',
  'setPracticeDefaultCapacity',
  'setRandomSource',
  'setRegistrationProfile',
  'setRotatingPartnerScoring',
  'setSanctionConstraints',
  'setSchedulingProfile',
  'setState',
  'setStructureOrder',
  'setSubOrder',
  'settleRotatingPartnerResult',
  'setTournamentCategories',
  'setTournamentDates',
  'setTournamentEndDate',
  'setTournamentId',
  'setTournamentLocalTimeZone',
  'setTournamentName',
  'setTournamentNotes',
  'setTournamentOtherIds',
  'setTournamentRecord',
  'setTournamentStartDate',
  'setTournamentStatus',
  'setTournamentTier',
  'setVenueTransit',
  'setVenueTransits',
  'shiftAdHocRounds',
  'shotParser',
  'shotSplitter',
  'snapIsoToGranularity',
  'snapToGranularity',
  'sortBlocksByStart',
  'sortEdges',
  'stampScope',
  'stringify',
  'stringifyMatchUpFormat',
  'submitApplication',
  'submitComplianceItem',
  'submitResult',
  'substituteParticipant',
  'suggestFormatPlans',
  'swapAdHocRounds',
  'swapDrawPositionAssignments',
  'tallyParticipantResults',
  'tieFormatGenderValidityCheck',
  'timeInsideBlock',
  'todsAvailabilityToBlocks',
  'toggleParticipantCheckInState',
  'toStatObjects',
  'tournamentMatchUps',
  'transitionAssignmentStatus',
  'transitionCertificationStatus',
  'transitionEvaluationStatus',
  'transitionToPostEvent',
  'unlinkTournament',
  'unlinkTournaments',
  'unPublishEvent',
  'unPublishEventSeeding',
  'unPublishOrderOfPlay',
  'unPublishParticipants',
  'unPublishTournamentInfo',
  'updateDrawIdsOrder',
  'updateEventProposal',
  'updateParticipantResults',
  'updatePracticeRegistration',
  'updateProposal',
  'updateScheduleScenario',
  'updateTeamLineUp',
  'updateTieMatchUpScore',
  'validateCategory',
  'validateCertification',
  'validateCollectionDefinition',
  'validateDateAvailability',
  'validateLineUp',
  'validateMatchUp',
  'validateMatchUpFormat',
  'validateMatchUpScore',
  'validateMCPMatch',
  'validateOfficiatingStatusTransition',
  'validatePlayoffGroups',
  'validatePresenceAttribution',
  'validateProposal',
  'validateScheduleScenario',
  'validateSchedulingProfile',
  'validateSchedulingProfileFormat',
  'validateScore',
  'validateSeason',
  'validateSegments',
  'validateSet',
  'validateSetScore',
  'validateStatusTransition',
  'validateTieFormat',
  'validMatchUp',
  'validMatchUps',
  'venueDayKey',
  'venueKey',
  'verifyComplianceItem',
  'version',
  'waitFor',
  'waiveComplianceItem',
  'withdrawApplication',
  'withdrawParticipantAtDrawPosition',
] as const;
