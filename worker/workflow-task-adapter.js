function createWorkflowTaskAdapter({ apiPatch, apiPost }) {
  async function updateTask(taskId, patch) {
    if (!taskId) {
      return null;
    }

    return await apiPatch(`/tasks/${taskId}`, patch);
  }

  async function updateTaskStep(stepId, patch) {
    if (!stepId) {
      return null;
    }

    return await apiPatch(`/task-steps/${stepId}`, patch);
  }

  async function createTaskStep(taskId, patch) {
    if (!taskId) {
      return null;
    }

    return await apiPost(`/tasks/${taskId}/steps`, patch);
  }

  return {
    createTaskStep,
    updateTask,
    updateTaskStep,
  };
}

module.exports = {
  createWorkflowTaskAdapter,
};
