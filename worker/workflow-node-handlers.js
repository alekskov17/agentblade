function createWorkflowNodeHandlers() {
  return {
    start: {
      type: "start",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          outputJson,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson);
        await runtime.completeNode(nodeExecution, node, outputJson, {
          nextNodeKey: nextNodeKey || null,
          stateJson,
        });

        return {
          nodeExecution,
          nextNodeKey: nextNodeKey || null,
        };
      },
    },
    llm_prompt: {
      type: "llm_prompt",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          outputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });
        await runtime.completeNode(nodeExecution, node, outputJson, {
          nextNodeKey: nextNodeKey || null,
          stateJson,
        });

        return {
          nodeExecution,
          nextNodeKey: nextNodeKey || null,
        };
      },
    },
    validation_stage: {
      type: "validation_stage",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          outputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });
        await runtime.completeNode(nodeExecution, node, outputJson, {
          nextNodeKey: nextNodeKey || null,
          stateJson,
        });

        return {
          nodeExecution,
          nextNodeKey: nextNodeKey || null,
        };
      },
    },
    condition: {
      type: "condition",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          outputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });

        const resolvedNextNodeKey = nextNodeKey
          || runtime.resolveNextNodeKey(node.key, {
            ...runtime.state.stateJson,
            ...stateJson,
            ...outputJson,
          });

        await runtime.completeNode(nodeExecution, node, outputJson, {
          nextNodeKey: resolvedNextNodeKey || null,
          stateJson,
        });

        return {
          nodeExecution,
          nextNodeKey: resolvedNextNodeKey || null,
        };
      },
    },
    set_task_state: {
      type: "set_task_state",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          outputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
          taskPatch,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });

        if (taskPatch && runtime.taskAdapter) {
          await runtime.taskAdapter.updateTask(runtime.state.taskId, taskPatch);
        }

        await runtime.completeNode(nodeExecution, node, outputJson, {
          nextNodeKey: nextNodeKey || null,
          stateJson,
        });

        return {
          nodeExecution,
          nextNodeKey: nextNodeKey || null,
        };
      },
    },
    mcp_tool: {
      type: "mcp_tool",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });

        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const mcpResult = await runtime.executeMcpToolNode(node, {
          inputJson,
          stateJson,
          config,
        });

        const nextKey = nextNodeKey || runtime.resolveNextNodeKey(node.key, {
          ...runtime.state.stateJson,
          ...stateJson,
          mcpResult,
        });

        await runtime.completeNode(nodeExecution, node, {
          toolServer: mcpResult.serverName,
          toolName: mcpResult.toolName,
          resultSummary: mcpResult.resultSummary,
        }, {
          nextNodeKey: nextKey || null,
          stateJson: {
            ...stateJson,
            mcpResult,
          },
        });

        return {
          nodeExecution,
          nextNodeKey: nextKey || null,
        };
      },
    },
    subagent: {
      type: "subagent",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });

        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const subagentResult = await runtime.executeSubagentNode(node, {
          inputJson,
          stateJson,
          config,
        });

        const nextKey = nextNodeKey || runtime.resolveNextNodeKey(node.key, {
          ...runtime.state.stateJson,
          ...stateJson,
          subagentResult,
        });

        await runtime.completeNode(nodeExecution, node, {
          model: subagentResult.model,
          resultSummary: subagentResult.resultSummary,
          subagentIndex: subagentResult.subagentIndex,
        }, {
          nextNodeKey: nextKey || null,
          stateJson: {
            ...stateJson,
            subagentResult,
          },
        });

        return {
          nodeExecution,
          nextNodeKey: nextKey || null,
        };
      },
    },
    user_input: {
      type: "user_input",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          fromNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });

        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const promptText = String(config.prompt || inputJson?.prompt || "User input is required to continue.").trim();
        const expectedAction = String(config.expectedAction || "user_input_required").trim() || "user_input_required";
        const waitingReason = String(config.waitingReason || promptText).trim() || "User input is required.";
        const taskPatch = {
          stage: String(config.taskStage || "blocked").trim() || "blocked",
          status: String(config.taskStatus || "blocked").trim() || "blocked",
          currentStep: promptText,
          expectedAction,
          resultSummary: waitingReason,
        };

        if (runtime.taskAdapter) {
          await runtime.taskAdapter.updateTask(runtime.state.taskId, taskPatch);
        }

        await runtime.waitAtNode(nodeExecution, node, {
          prompt: promptText,
          expectedAction,
        }, {
          waitingReason,
          stateJson: {
            ...stateJson,
            userInputRequest: {
              prompt: promptText,
              expectedAction,
            },
          },
          resultJson: {
            waitingFor: "user_input",
            prompt: promptText,
          },
        });

        return {
          nodeExecution,
          nextNodeKey: "",
          stop: true,
          waiting: true,
        };
      },
    },
    agent_loop: {
      type: "agent_loop",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, { fromNodeKey });

        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};

        const loopResult = await runtime.executeAgentLoopNode(node, {
          inputJson,
          stateJson,
          config,
        });

        const storeAs = String(config.storeAs || "agentLoopResult").trim() || "agentLoopResult";
        const nextKey = nextNodeKey || runtime.resolveNextNodeKey(node.key, {
          ...runtime.state.stateJson,
          ...stateJson,
          [storeAs]: loopResult,
        });

        await runtime.completeNode(nodeExecution, node, {
          finalText: loopResult.finalText,
          iterations: loopResult.iterations,
          toolCallCount: loopResult.toolCallLog.length,
        }, {
          nextNodeKey: nextKey || null,
          stateJson: {
            ...stateJson,
            [storeAs]: loopResult,
          },
        });

        return {
          nodeExecution,
          nextNodeKey: nextKey || null,
        };
      },
    },
    finish: {
      type: "finish",
      async execute(ctx) {
        const {
          runtime,
          node,
          inputJson,
          outputJson,
          fromNodeKey,
          nextNodeKey,
          stateJson,
        } = ctx;

        const nodeExecution = await runtime.enterNode(node, inputJson, {
          fromNodeKey,
        });
        await runtime.completeNode(nodeExecution, node, outputJson, {
          nextNodeKey: nextNodeKey || node.key || null,
          stateJson,
        });

        return {
          nodeExecution,
          nextNodeKey: nextNodeKey || node.key || null,
        };
      },
    },
  };
}

module.exports = {
  createWorkflowNodeHandlers,
};
