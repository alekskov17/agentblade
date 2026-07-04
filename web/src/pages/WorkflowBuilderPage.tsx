import { useState, useEffect, useRef, useCallback } from "react";
import {
  useWorkflowById,
  useWorkflowBuilderMcp,
  useSaveWorkflow,
  usePublishWorkflow,
  useAssignWorkflow,
  useGenerateDynamicWorkflow,
  useValidateWorkflowGraph,
} from "@/hooks/useTaskWorkflows";
import type {
  GeneratedTaskWorkflow,
  TaskWorkflowDefinition,
  TaskWorkflowValidationResult,
  TaskWorkflowVersion,
} from "@/types";

declare global {
  interface Window {
    TaskWorkflowVisualBuilder?: {
      mount: (opts: {
        element: HTMLElement;
        graph: unknown;
        stateMap: unknown;
        mcp: unknown;
        onGraphChange: (args: { nodes: unknown[]; edges: unknown[]; stateMap?: unknown }) => void;
        onValidationChange: (v: { issues: unknown[]; issueCount: number; canPublish: boolean }) => void;
        onSelectionChange: () => void;
      }) => void;
      unmount?: () => void;
    };
  }
}

const params = new URLSearchParams(window.location.search);
const WORKFLOW_ID = params.get("workflowId") ?? "";
const PROJECT_ID = params.get("projectId") ?? "";

function getEditableVersion(workflow: TaskWorkflowDefinition): TaskWorkflowVersion | null {
  const versions = workflow.versions ?? [];
  return versions.find((v) => v.status === "draft") ?? workflow.activeVersion ?? null;
}

function validateGraph(graph: unknown): string[] {
  const errors: string[] = [];
  if (!graph || typeof graph !== "object") { errors.push("Graph must be an object."); return errors; }
  const g = graph as Record<string, unknown>;
  if (!Array.isArray(g.nodes)) errors.push("Graph must have a nodes array.");
  if (!Array.isArray(g.edges)) errors.push("Graph must have an edges array.");
  if (!g.startNodeKey) errors.push("Graph meta must define startNodeKey.");
  return errors;
}

function safeJson(v: unknown, fallback: unknown = null): string {
  return JSON.stringify(v ?? fallback, null, 2);
}

function parseJson<T>(s: string, fallback: T): T {
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

type FormState = {
  name: string; slug: string; description: string;
  graphMeta: string; nodes: string; edges: string; stateMap: string;
};

function workflowToForm(workflow: TaskWorkflowDefinition): FormState {
  const ver = getEditableVersion(workflow);
  const raw = (ver?.graphJson ?? {}) as Record<string, unknown>;
  const { nodes, edges, ...meta } = raw as { nodes?: unknown; edges?: unknown; [k: string]: unknown };
  return {
    name: workflow.name ?? "",
    slug: workflow.slug ?? "",
    description: workflow.description ?? "",
    graphMeta: safeJson(Object.keys(meta).length ? meta : { version: 1, startNodeKey: "start" }),
    nodes: safeJson(nodes, []),
    edges: safeJson(edges, []),
    stateMap: safeJson(ver?.topLevelStateMapJson, {}),
  };
}

export function WorkflowBuilderPage() {
  useEffect(() => {
    document.body.classList.add("page-scrollable");
    return () => document.body.classList.remove("page-scrollable");
  }, []);

  const { data: workflow, isLoading } = useWorkflowById(WORKFLOW_ID || null);
  const { data: mcp } = useWorkflowBuilderMcp(PROJECT_ID || null);
  const { mutateAsync: save, isPending: saving } = useSaveWorkflow(WORKFLOW_ID || null);
  const { mutateAsync: publish, isPending: publishing } = usePublishWorkflow(WORKFLOW_ID || null);
  const { mutateAsync: assign, isPending: assigning } = useAssignWorkflow(WORKFLOW_ID || null);
  const { mutateAsync: generateWorkflow, isPending: generating } = useGenerateDynamicWorkflow();
  const { mutateAsync: validateWorkflow, isPending: validating } = useValidateWorkflowGraph();

  const [form, setForm] = useState<FormState>({
    name: "", slug: "", description: "",
    graphMeta: safeJson({ version: 1, startNodeKey: "start" }),
    nodes: "[]", edges: "[]", stateMap: "{}",
  });
  const [taskPrompt, setTaskPrompt] = useState("");
  const [banner, setBanner] = useState<{ msg: string; type: "error" | "success" } | null>(null);
  const [validation, setValidation] = useState<{ errors: string[]; canPublish: boolean }>({ errors: [], canPublish: true });
  const [serverValidation, setServerValidation] = useState<TaskWorkflowValidationResult | null>(null);
  const [generationResult, setGenerationResult] = useState<GeneratedTaskWorkflow | null>(null);
  const [preview, setPreview] = useState("{}");

  const builderRef = useRef<HTMLDivElement>(null);
  const builderMounted = useRef(false);
  const [builderRevision, setBuilderRevision] = useState(0);

  // Populate form when workflow loads
  useEffect(() => {
    if (!workflow) return;
    setForm(workflowToForm(workflow));
    setTaskPrompt(workflow.description ?? workflow.name ?? "");
    window.TaskWorkflowVisualBuilder?.unmount?.();
    builderMounted.current = false;
    setBuilderRevision((value) => value + 1);
  }, [workflow?.id]);

  const buildGraph = useCallback((f: FormState) => ({
    ...parseJson(f.graphMeta, { version: 1, startNodeKey: "start" }),
    nodes: parseJson<unknown[]>(f.nodes, []),
    edges: parseJson<unknown[]>(f.edges, []),
  }), []);

  const runValidation = useCallback((f: FormState, extraErrors: string[] = []) => {
    const graph = buildGraph(f);
    const base = validateGraph(graph);
    const all = Array.from(new Set([...base, ...extraErrors]));
    setValidation({ errors: all, canPublish: all.length === 0 });
    setPreview(safeJson(graph));
  }, [buildGraph]);

  useEffect(() => { runValidation(form); }, [form, runValidation]);

  // Mount visual builder from current form state so generated drafts re-render correctly.
  useEffect(() => {
    if (!builderRef.current || builderMounted.current || !mcp) return;
    const builder = window.TaskWorkflowVisualBuilder;
    if (!builder?.mount) {
      builderRef.current.innerHTML = '<div class="hint" style="padding:12px">Visual builder bundle unavailable.</div>';
      return;
    }
    builderMounted.current = true;
    const graph = {
      ...parseJson(form.graphMeta, { version: 1, startNodeKey: "start" }),
      nodes: parseJson<unknown[]>(form.nodes, []),
      edges: parseJson<unknown[]>(form.edges, []),
    };
    const sm = parseJson(form.stateMap, {});
    builder.mount({
      element: builderRef.current,
      graph,
      stateMap: sm,
      mcp,
      onGraphChange: ({ nodes, edges, stateMap: nextSm }) => {
        setForm((prev) => ({
          ...prev,
          nodes: safeJson(nodes, []),
          edges: safeJson(edges, []),
          ...(nextSm !== undefined ? { stateMap: safeJson(nextSm) } : {}),
        }));
      },
      onValidationChange: (v) => {
        const issues = (v.issues ?? []) as Array<{ scope?: string; key?: string; message?: string }>;
        const msgs = issues.map((i) => `[${i.scope}:${i.key}] ${i.message}`);
        setValidation({ errors: msgs, canPublish: v.canPublish });
      },
      onSelectionChange: () => {},
    });
  }, [mcp, builderRevision, form.graphMeta, form.nodes, form.edges, form.stateMap]);

  const applyWorkflowDraft = useCallback((generated: {
    workflowName?: string;
    workflowSlug?: string;
    description?: string;
    graphJson: Record<string, unknown>;
    topLevelStateMapJson?: Record<string, unknown>;
  }) => {
    const { nodes, edges, ...meta } = generated.graphJson ?? {};
    setForm({
      name: generated.workflowName || form.name,
      slug: generated.workflowSlug || form.slug,
      description: generated.description || form.description,
      graphMeta: safeJson(Object.keys(meta || {}).length ? meta : { version: 1, startNodeKey: "start" }),
      nodes: safeJson(nodes, []),
      edges: safeJson(edges, []),
      stateMap: safeJson(generated.topLevelStateMapJson ?? {}, {}),
    });
    window.TaskWorkflowVisualBuilder?.unmount?.();
    builderMounted.current = false;
    setBuilderRevision((value) => value + 1);
  }, [form.description, form.name, form.slug]);

  const f = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((p) => ({ ...p, [key]: e.target.value }));

  const run = async (task: () => Promise<void>) => {
    setBanner(null);
    try { await task(); }
    catch (err) { setBanner({ msg: (err as Error).message ?? "Unknown error", type: "error" }); }
  };

  const handleSave = () => run(async () => {
    if (form.name.length < 2 || form.slug.length < 2) throw new Error("Name and slug must be at least 2 characters.");
    const graph = buildGraph(form);
    const errs = validateGraph(graph);
    if (errs.length) throw new Error(errs[0]);
    const data: Partial<TaskWorkflowDefinition> = {
      name: form.name, slug: form.slug, description: form.description,
      graphJson: graph, topLevelStateMapJson: parseJson(form.stateMap, {}),
    };
    await save(data);
    setBanner({ msg: "Workflow saved.", type: "success" });
  });

  const handlePublish = () => run(async () => {
    if (!validation.canPublish) throw new Error("Fix validation issues before publishing.");
    await publish();
    setBanner({ msg: "Workflow published.", type: "success" });
  });

  const handleAssign = () => run(async () => {
    if (!PROJECT_ID) throw new Error("projectId is required to assign.");
    await assign(PROJECT_ID);
    setBanner({ msg: "Workflow assigned to project.", type: "success" });
  });

  const handleGenerate = () => run(async () => {
    if (taskPrompt.trim().length < 10) throw new Error("Task prompt must be at least 10 characters.");
    const generated = await generateWorkflow({
      projectId: PROJECT_ID || undefined,
      taskText: taskPrompt.trim(),
      workflowName: form.name.trim() || workflow?.name || undefined,
      workflowSlug: form.slug.trim() || workflow?.slug || undefined,
      description: form.description.trim() || undefined,
      maxNodes: 12,
      requireUserApproval: true,
      requireValidationBeforeFinish: true,
    });
    setGenerationResult(generated);
    setServerValidation(generated.validation);
    applyWorkflowDraft(generated);
    setBanner({
      msg: generated.validation.canPublish
        ? "Dynamic workflow generated and applied to draft."
        : `Dynamic workflow generated with ${generated.validation.issueCount} validation issue(s).`,
      type: generated.validation.canPublish ? "success" : "error",
    });
  });

  const handleServerValidate = () => run(async () => {
    const graph = buildGraph(form) as Record<string, unknown>;
    const result = await validateWorkflow({
      graphJson: graph,
      topLevelStateMapJson: parseJson(form.stateMap, {}),
    });
    setServerValidation(result);
    setBanner({
      msg: result.canPublish ? "Server-side validation passed." : `Server-side validation found ${result.issueCount} issue(s).`,
      type: result.canPublish ? "success" : "error",
    });
  });

  if (!WORKFLOW_ID) return <div style={{ padding: 24, color: "var(--danger)" }}>workflowId is required in URL params.</div>;
  if (isLoading) return <div style={{ padding: 24 }} className="hint">Loading workflow…</div>;
  if (!workflow) return <div style={{ padding: 24, color: "var(--danger)" }}>Workflow not found.</div>;

  const editableVersion = getEditableVersion(workflow);
  const isDraft = editableVersion?.status === "draft";

  return (
    <div style={{ minHeight: "100vh", overflowY: "auto", background: "var(--bg)" }}>
      <div className="workflow-screen">
        {/* Header */}
        <header className="workflow-screen-head">
          <div>
            <div className="meta" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              Task Lifecycle
              {isDraft && (
                <span style={{
                  display: "inline-flex", alignItems: "center", gap: 4,
                  fontSize: 11, fontWeight: 600, letterSpacing: "0.04em",
                  color: "var(--warning, #f59e0b)",
                  background: "color-mix(in srgb, var(--warning, #f59e0b) 12%, transparent)",
                  border: "1px solid color-mix(in srgb, var(--warning, #f59e0b) 30%, transparent)",
                  borderRadius: 4, padding: "1px 7px",
                }}>
                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor", display: "inline-block" }} />
                  DRAFT
                </span>
              )}
            </div>
            <h1 className="workflow-screen-title">{workflow.name || "Workflow"}</h1>
          </div>
          <div className="workflow-screen-actions">
            <button className="btn secondary" onClick={() => { window.location.href = "/"; }}>Back</button>
            <button className="btn secondary" onClick={handleAssign} disabled={assigning}>{assigning ? "…" : "Assign"}</button>
            <button className="btn secondary" onClick={handlePublish} disabled={publishing || !validation.canPublish}>
              {publishing ? "…" : "Publish"}
            </button>
            <button className="btn" onClick={handleSave} disabled={saving}>{saving ? "Saving…" : "Save Draft"}</button>
          </div>
        </header>

        {/* Banner */}
        {banner && (
          <div className={`banner ${banner.type}`}>{banner.msg}</div>
        )}

        <section className="workflow-screen-grid">
          {/* Visual Builder */}
          <div className="mini-card">
            <div className="item-title">Visual Builder</div>
            <div ref={builderRef} className="task-workflow-visual-builder-host" style={{ marginTop: 12 }} />
          </div>

          {/* Meta */}
          <div className="mini-card">
            <div className="item-title">Workflow Meta</div>
            <div className="panel-grid" style={{ marginTop: 12 }}>
              <div className="form-grid" style={{ gridColumn: "1 / -1" }}>
                <div className="section-title">Dynamic Generation Prompt</div>
                <textarea
                  className="textarea"
                  value={taskPrompt}
                  onChange={(e) => setTaskPrompt(e.target.value)}
                  rows={4}
                  placeholder="Опиши задачу, например: нужно развернуть сервер для сайта на Битрикс в Docker, проверить свободные порты, показать план пользователю, затем поднять контейнеры и провести health-check."
                />
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button className="btn secondary" onClick={handleGenerate} disabled={generating}>
                    {generating ? "Generating…" : "Generate Dynamic Workflow"}
                  </button>
                  <button className="btn secondary" onClick={handleServerValidate} disabled={validating}>
                    {validating ? "Validating…" : "Server Validate"}
                  </button>
                </div>
                {generationResult && (
                  <div className="mini-card" style={{ marginTop: 12 }}>
                    <div className="section-title">Generation Result</div>
                    <div className="hint" style={{ marginTop: 8 }}>
                      <div><strong>Mode:</strong> {generationResult.generationMode}</div>
                      <div><strong>Summary:</strong> {generationResult.generationSummary}</div>
                      <div><strong>Rationale:</strong> {generationResult.rationale}</div>
                    </div>
                  </div>
                )}
              </div>
              <div className="form-grid">
                <div className="section-title">Name</div>
                <input className="field" value={form.name} onChange={f("name")} />
              </div>
              <div className="form-grid">
                <div className="section-title">Slug</div>
                <input className="field" value={form.slug} onChange={f("slug")} />
              </div>
              <div className="form-grid" style={{ gridColumn: "1 / -1" }}>
                <div className="section-title">Description</div>
                <textarea className="textarea" value={form.description} onChange={f("description")} rows={2} />
              </div>
              <div className="form-grid">
                <div className="section-title">Graph Meta (JSON)</div>
                <textarea className="textarea json-textarea" value={form.graphMeta} onChange={f("graphMeta")}
                  style={{ fontFamily: "monospace", fontSize: 12 }} rows={4} />
              </div>
              <div className="form-grid">
                <div className="section-title">Validation</div>
                <div className="mini-card">
                  {validation.errors.length === 0
                    ? <div className="hint" style={{ color: "var(--success)" }}>Validation passed.</div>
                    : <div className="hint" style={{ color: "var(--danger)" }}>
                        {validation.errors.map((e, i) => <div key={i}>{e}</div>)}
                      </div>
                  }
                </div>
              </div>
              <div className="form-grid">
                <div className="section-title">Server Validation</div>
                <div className="mini-card">
                  {!serverValidation
                    ? <div className="hint">Run server validation to check graph rules and publish readiness.</div>
                    : serverValidation.canPublish
                      ? <div className="hint" style={{ color: "var(--success)" }}>Server validation passed.</div>
                      : <div className="hint" style={{ color: "var(--danger)" }}>
                          {serverValidation.issues.map((e, i) => <div key={i}>{e}</div>)}
                        </div>
                  }
                </div>
              </div>
            </div>
          </div>

          {/* Raw JSON */}
          <details className="mini-card">
            <summary className="section-title" style={{ cursor: "pointer" }}>Raw JSON</summary>
            <div className="panel-grid" style={{ marginTop: 12 }}>
              <div className="form-grid">
                <div className="section-title">Nodes</div>
                <textarea className="textarea json-textarea" value={form.nodes} onChange={f("nodes")}
                  style={{ fontFamily: "monospace", fontSize: 12 }} rows={8} />
              </div>
              <div className="form-grid">
                <div className="section-title">Edges</div>
                <textarea className="textarea json-textarea" value={form.edges} onChange={f("edges")}
                  style={{ fontFamily: "monospace", fontSize: 12 }} rows={8} />
              </div>
              <div className="form-grid">
                <div className="section-title">State Map</div>
                <textarea className="textarea json-textarea" value={form.stateMap} onChange={f("stateMap")}
                  style={{ fontFamily: "monospace", fontSize: 12 }} rows={8} />
              </div>
              <div className="form-grid">
                <div className="section-title">Graph Preview</div>
                <textarea className="textarea json-textarea" value={preview} readOnly
                  style={{ fontFamily: "monospace", fontSize: 12 }} rows={8} />
              </div>
            </div>
          </details>
        </section>
      </div>
    </div>
  );
}
