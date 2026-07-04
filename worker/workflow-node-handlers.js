function createWorkflowNodeHandlers() {
  function extractDecompositionExecution(loopResult) {
    const execution = loopResult?.rawSdkResult?.decompositionExecution;
    if (execution && typeof execution === "object" && !Array.isArray(execution)) {
      return execution;
    }
    return null;
  }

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
    portainer_template_preflight: {
      type: "portainer_template_preflight",
      async execute(ctx) {
        const { runtime, node, inputJson, fromNodeKey, nextNodeKey, stateJson } = ctx;
        const nodeExecution = await runtime.enterNode(node, inputJson, { fromNodeKey });
        const configSource = ctx.config && typeof ctx.config === "object" && !Array.isArray(ctx.config)
          ? ctx.config
          : node?.config;
        const config = configSource && typeof configSource === "object" && !Array.isArray(configSource)
          ? configSource
          : {};
        const preflightResult = await runtime.executePortainerTemplatePreflightNode(node, {
          inputJson,
          stateJson,
          config,
        });
        const storeAs = String(config.storeAs || "portainerDeployState").trim() || "portainerDeployState";
        const nextKey = nextNodeKey || runtime.resolveNextNodeKey(node.key, {
          ...runtime.state.stateJson,
          ...stateJson,
          [storeAs]: preflightResult,
        });

        await runtime.completeNode(nodeExecution, node, {
          ok: preflightResult.ok,
          canDeploy: preflightResult.canDeploy,
          stackName: preflightResult.stackName,
          templateId: preflightResult.templateId,
          mode: preflightResult.mode,
          update: preflightResult.update,
          issues: preflightResult.issues,
        }, {
          nextNodeKey: nextKey || null,
          stateJson: {
            ...stateJson,
            [storeAs]: preflightResult,
          },
        });

        return { nodeExecution, nextNodeKey: nextKey || null };
      },
    },
    portainer_deploy_template: {
      type: "portainer_deploy_template",
      async execute(ctx) {
        const { runtime, node, inputJson, fromNodeKey, nextNodeKey, stateJson } = ctx;
        const nodeExecution = await runtime.enterNode(node, inputJson, { fromNodeKey });
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const deployResult = await runtime.executePortainerDeployTemplateNode(node, {
          inputJson,
          stateJson,
          config,
        });
        const storeAs = String(config.storeAs || "portainerDeployResult").trim() || "portainerDeployResult";
        const nextKey = nextNodeKey || runtime.resolveNextNodeKey(node.key, {
          ...runtime.state.stateJson,
          ...stateJson,
          [storeAs]: deployResult,
        });

        await runtime.completeNode(nodeExecution, node, {
          ok: deployResult.ok,
          deployed: deployResult.deployed,
          stackName: deployResult.stackName,
          mode: deployResult.mode,
          update: deployResult.update,
          issues: deployResult.issues,
        }, {
          nextNodeKey: nextKey || null,
          stateJson: {
            ...stateJson,
            [storeAs]: deployResult,
          },
        });

        return { nodeExecution, nextNodeKey: nextKey || null };
      },
    },
    portainer_deploy_verify: {
      type: "portainer_deploy_verify",
      async execute(ctx) {
        const { runtime, node, inputJson, fromNodeKey, nextNodeKey, stateJson } = ctx;
        const nodeExecution = await runtime.enterNode(node, inputJson, { fromNodeKey });
        const config = node?.config && typeof node.config === "object" && !Array.isArray(node.config)
          ? node.config
          : {};
        const verificationResult = await runtime.executePortainerDeployVerifyNode(node, {
          inputJson,
          stateJson,
          config,
        });
        const storeAs = String(config.storeAs || "portainerDeployVerification").trim() || "portainerDeployVerification";
        const nextKey = nextNodeKey || runtime.resolveNextNodeKey(node.key, {
          ...runtime.state.stateJson,
          ...stateJson,
          [storeAs]: verificationResult,
        });

        await runtime.completeNode(nodeExecution, node, {
          ok: verificationResult.ok,
          verdict: verificationResult.verdict,
          stackName: verificationResult.stackName,
          serviceCount: verificationResult.serviceCount,
          issues: verificationResult.issues,
        }, {
          nextNodeKey: nextKey || null,
          stateJson: {
            ...stateJson,
            [storeAs]: verificationResult,
          },
        });

        return { nodeExecution, nextNodeKey: nextKey || null };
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

        if (typeof runtime.apiPost === "function" && runtime.run?.branchId) {
          const chatMessage = [
            "Workflow ждёт подтверждение пользователя.",
            waitingReason,
            "",
            "Ответьте в общем чате: подтвердите выполнение или напишите, что нужно скорректировать.",
          ].join("\n").trim();

          await runtime.apiPost("/messages", {
            branchId: runtime.run.branchId,
            runId: runtime.run.id,
            role: "assistant",
            kind: "workflow_waiting",
            contentText: chatMessage,
          }).catch(() => {});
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
            ...(extractDecompositionExecution(loopResult)
              ? { decompositionExecution: extractDecompositionExecution(loopResult) }
              : {}),
          },
        });

        return {
          nodeExecution,
          nextNodeKey: nextKey || null,
        };
      },
    },
    wait_condition: {
      type: "wait_condition",
      async execute(ctx) {
        // Polling logic is in the prelude handler in worker.js.
        // This records the node in workflow history on resume.
        const { runtime, node, inputJson, outputJson, fromNodeKey, nextNodeKey, stateJson } = ctx;
        const nodeExecution = await runtime.enterNode(node, inputJson, { fromNodeKey });
        await runtime.completeNode(nodeExecution, node, outputJson || {}, {
          nextNodeKey: nextNodeKey || null,
          stateJson,
        });
        return { nodeExecution, nextNodeKey: nextNodeKey || null };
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
