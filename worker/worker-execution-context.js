function createWorkerExecutionContext(services) {
  return {
    apiGet: services.apiGet,
    apiPatch: services.apiPatch,
    apiPost: services.apiPost,
    applyTaskStepUpdate: services.applyTaskStepUpdate,
    buildTaskStateAuditBlock: services.buildTaskStateAuditBlock,
    buildTaskStepAuditBlock: services.buildTaskStepAuditBlock,
    deriveTaskStateHeuristics: services.deriveTaskStateHeuristics,
    executeWorkflowPrelude: services.executeWorkflowPrelude,
    executeWorkflowTail: services.executeWorkflowTail,
    executeWorkflowValidationRoute: services.executeWorkflowValidationRoute,
    extractTaggedBlock: services.extractTaggedBlock,
    generateAssistantReply: services.generateAssistantReply,
    normalizeCurrentStep: services.normalizeCurrentStep,
    normalizeTaskState: services.normalizeTaskState,
    parseTaskStateBlock: services.parseTaskStateBlock,
    parseTaskStepUpdateBlock: services.parseTaskStepUpdateBlock,
    replyLooksLikePlanOnly: services.replyLooksLikePlanOnly,
    shouldRunValidation: services.shouldRunValidation,
    stripTaskStateBlock: services.stripTaskStateBlock,
    summarizeReply: services.summarizeReply,
    validateAssistantResult: services.validateAssistantResult,
  };
}

module.exports = {
  createWorkerExecutionContext,
};
