function normalizeContext(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function executeWorkflowRoute({
  runtime,
  startNodeKey,
  initialContext = {},
  routeHandlers = {},
  maxSteps = 16,
}) {
  if (!runtime?.isEnabled() || !startNodeKey) {
    return {
      context: normalizeContext(initialContext),
      lastNodeKey: "",
      steps: [],
      stopped: true,
    };
  }

  const steps = [];
  let context = normalizeContext(initialContext);
  let currentNode = runtime.getNodeByKey(startNodeKey);
  let previousNodeKey = context.fromNodeKey || runtime.state.currentNodeKey || null;
  let lastNodeKey = "";
  let stopped = false;
  let waiting = false;
  let guard = 0;

  while (currentNode && guard < maxSteps) {
    guard += 1;
    const handlerKey = runtime.resolveHandlerKey(currentNode);
    const routeHandler = routeHandlers[handlerKey] || routeHandlers[currentNode.type] || null;
    const defaultNextNodeKey = runtime.resolveNextNodeKey(currentNode.key, {
      ...runtime.state.stateJson,
      ...context,
    });

    let result = {
      contextPatch: {},
      nextNodeKey: defaultNextNodeKey,
      stop: false,
    };

    if (typeof routeHandler === "function") {
      result = await routeHandler({
        runtime,
        node: currentNode,
        handlerKey,
        context,
        previousNodeKey,
        defaultNextNodeKey,
      }) || result;
    }

    context = {
      ...context,
      ...normalizeContext(result.contextPatch),
    };
    lastNodeKey = currentNode.key;
    steps.push({
      nodeKey: currentNode.key,
      handlerKey,
      nextNodeKey: result.nextNodeKey || "",
    });

    if (result.stop) {
      stopped = true;
      waiting = Boolean(result.waiting);
      break;
    }

    previousNodeKey = currentNode.key;
    currentNode = result.nextNodeKey ? runtime.getNodeByKey(result.nextNodeKey) : null;
  }

  return {
    context,
    lastNodeKey,
    steps,
    stopped,
    waiting,
  };
}

module.exports = {
  executeWorkflowRoute,
};
