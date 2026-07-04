import { useEffect, useMemo, useState } from "react";
import {
  useClearRagProjectKey,
  useRagProject,
  useRagProjects,
  useRegenerateRagProjectKey,
  useSetRagProjectKey,
  useUpdateRagProjectMetadata,
} from "@/hooks/useRagProjects";
import { useCreateProject } from "@/hooks/useProjects";
import type { RagProjectStats, RagSourceStats } from "@/types";
import { ConfirmModal } from "@/components/ConfirmModal";

function slugifyProjectName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function StatusPill({ status, count }: { status: string; count?: number }) {
  const color =
    status === "ready" ? "#22c55e" :
    status === "indexing" ? "#f59e0b" :
    status === "failed" ? "#ef4444" :
    "#9ca3af";
  return (
    <span style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 6,
      padding: "2px 8px",
      borderRadius: 999,
      border: `1px solid ${color}40`,
      background: `${color}16`,
      color,
      fontSize: 11,
      fontWeight: 600,
    }}>
      {status}{typeof count === "number" ? `: ${count}` : ""}
    </span>
  );
}

function fmtDate(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

function SourceCard({ source }: { source: RagSourceStats }) {
  return (
    <div className="mini-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>{source.kind}</div>
        <StatusPill status={source.status} />
      </div>
      <div className="hint" style={{ fontSize: 11, wordBreak: "break-all" }}>{source.rootPath}</div>
      <div className="kv-grid">
        <div className="kv-row"><div className="kv-label">Indexed files</div><div className="kv-value">{source.indexedFileCount}</div></div>
        <div className="kv-row"><div className="kv-label">Deleted files</div><div className="kv-value">{source.deletedFileCount}</div></div>
        <div className="kv-row"><div className="kv-label">Chunks</div><div className="kv-value">{source.chunkCount}</div></div>
        <div className="kv-row"><div className="kv-label">Last indexed</div><div className="kv-value">{fmtDate(source.lastIndexedAt)}</div></div>
      </div>
      {source.lastErrorText && (
        <div style={{ color: "#ef4444", fontSize: 11, whiteSpace: "pre-wrap" }}>{source.lastErrorText}</div>
      )}
    </div>
  );
}

function ProjectOverview({ project }: { project: RagProjectStats }) {
  const [editName, setEditName] = useState(project.name);
  const [editSlug, setEditSlug] = useState(project.slug);
  const [editDescription, setEditDescription] = useState(project.description || "");
  const [editProvider, setEditProvider] = useState(project.externalAuth.provider || "");
  const [editExternalProjectId, setEditExternalProjectId] = useState(project.externalAuth.externalProjectId || "");
  const [editRootPath, setEditRootPath] = useState(project.workspace?.rootPath || "");
  const [manualKey, setManualKey] = useState("");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const { mutateAsync: updateMetadata, isPending: isSavingMetadata } = useUpdateRagProjectMetadata(project.projectId);
  const { mutateAsync: setKey, isPending: isSavingKey } = useSetRagProjectKey(project.projectId);
  const { mutateAsync: regenerateKey, isPending: isRegenerating } = useRegenerateRagProjectKey(project.projectId);
  const { mutateAsync: clearKey, isPending: isClearing } = useClearRagProjectKey(project.projectId);

  useEffect(() => {
    setEditName(project.name);
    setEditSlug(project.slug);
    setEditDescription(project.description || "");
    setEditProvider(project.externalAuth.provider || "");
    setEditExternalProjectId(project.externalAuth.externalProjectId || "");
    setEditRootPath(project.workspace?.rootPath || "");
    setManualKey("");
    setGeneratedKey(null);
    setShowClearConfirm(false);
  }, [project.projectId]);

  async function handleSaveMetadata() {
    await updateMetadata({
      name: editName.trim(),
      slug: editSlug.trim(),
      description: editDescription,
      provider: editProvider.trim(),
      externalProjectId: editExternalProjectId.trim(),
      rootPath: editRootPath.trim() || undefined,
    });
  }

  async function handleSaveKey() {
    const key = manualKey.trim();
    if (!key) return;
    await setKey(key);
    setGeneratedKey(key);
    setManualKey("");
  }

  async function handleRegenerate() {
    const result = await regenerateKey();
    setGeneratedKey(result.projectApiKey);
    setManualKey("");
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{project.name}</div>
            <div className="hint" style={{ marginTop: 4 }}>{project.slug}</div>
            {project.description && (
              <div style={{ marginTop: 8, fontSize: 13, whiteSpace: "pre-wrap" }}>{project.description}</div>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <StatusPill status="ready" count={project.sourceStatuses.ready} />
            <StatusPill status="indexing" count={project.sourceStatuses.indexing} />
            <StatusPill status="failed" count={project.sourceStatuses.failed} />
            <StatusPill status="pending" count={project.sourceStatuses.pending} />
          </div>
        </div>
      </div>

      <div className="mini-card">
        <div className="item-title" style={{ marginBottom: 8 }}>Project stats</div>
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">Sources</div><div className="kv-value">{project.sourceCount}</div></div>
          <div className="kv-row"><div className="kv-label">Indexed files</div><div className="kv-value">{project.indexedFileCount}</div></div>
          <div className="kv-row"><div className="kv-label">Deleted files</div><div className="kv-value">{project.deletedFileCount}</div></div>
          <div className="kv-row"><div className="kv-label">Chunks</div><div className="kv-value">{project.chunkCount}</div></div>
          <div className="kv-row"><div className="kv-label">Embeddings</div><div className="kv-value">{project.embeddingCount}</div></div>
          <div className="kv-row"><div className="kv-label">Last indexed</div><div className="kv-value">{fmtDate(project.lastIndexedAt)}</div></div>
          <div className="kv-row"><div className="kv-label">Workspace root</div><div className="kv-value">{project.workspace?.rootPath || "—"}</div></div>
          <div className="kv-row"><div className="kv-label">Runtime</div><div className="kv-value">{project.workspace?.runtimeProfile || "—"}</div></div>
          <div className="kv-row"><div className="kv-label">Provider</div><div className="kv-value">{project.externalAuth.provider || "—"}</div></div>
          <div className="kv-row"><div className="kv-label">External ID</div><div className="kv-value">{project.externalAuth.externalProjectId || "—"}</div></div>
          <div className="kv-row"><div className="kv-label">Project key</div><div className="kv-value">{project.externalAuth.hasProjectApiKey ? "configured" : "missing"}</div></div>
        </div>
        {project.externalAuth.usesFallbackExternalProjectId && (
          <div className="hint" style={{ marginTop: 8, fontSize: 11 }}>
            External ID не был задан явно. Сейчас используется стабильный fallback по slug проекта.
          </div>
        )}
      </div>

      <div className="mini-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="item-title">Project Metadata</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
          <input className="field" placeholder="Project name" value={editName} onChange={(e) => setEditName(e.target.value)} />
          <input className="field" placeholder="project-slug" value={editSlug} onChange={(e) => setEditSlug(slugifyProjectName(e.target.value))} />
          <input className="field" placeholder="Provider" value={editProvider} onChange={(e) => setEditProvider(e.target.value)} />
          <input className="field" placeholder="External ID" value={editExternalProjectId} onChange={(e) => setEditExternalProjectId(e.target.value)} />
          <input className="field" placeholder="Root path" value={editRootPath} onChange={(e) => setEditRootPath(e.target.value)} />
        </div>
        <textarea
          className="field"
          placeholder="Description"
          rows={3}
          style={{ resize: "vertical", minHeight: 72 }}
          value={editDescription}
          onChange={(e) => setEditDescription(e.target.value)}
        />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            className="btn"
            disabled={isSavingMetadata || !editName.trim() || !editSlug.trim() || !editExternalProjectId.trim()}
            onClick={handleSaveMetadata}
          >
            {isSavingMetadata ? "Saving…" : "Save Metadata"}
          </button>
        </div>
      </div>

      <div className="mini-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="item-title">Project Key Management</div>
        <div className="hint" style={{ fontSize: 12 }}>
          Внешняя IDE использует project-scoped key в заголовке <code>x-rag-project-key</code>. Сервер хранит только hash, поэтому существующий ключ не показывается.
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            className="field"
            style={{ minWidth: 320, flex: 1 }}
            placeholder="Введите новый project key"
            value={manualKey}
            onChange={(e) => setManualKey(e.target.value)}
          />
          <button
            className="btn"
            disabled={isSavingKey || isRegenerating || isClearing || manualKey.trim().length < 8}
            onClick={handleSaveKey}
          >
            {isSavingKey ? "Saving…" : "Set Key"}
          </button>
          <button
            className="btn secondary"
            disabled={isSavingKey || isRegenerating || isClearing}
            onClick={handleRegenerate}
          >
            {isRegenerating ? "Generating…" : "Regenerate"}
          </button>
          <button
            className="btn secondary"
            disabled={isSavingKey || isRegenerating || isClearing || !project.externalAuth.hasProjectApiKey}
            style={{ color: "var(--danger, #dc2626)" }}
            onClick={() => setShowClearConfirm(true)}
          >
            Clear
          </button>
        </div>

        {generatedKey && (
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: 12,
              background: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 12 }}>Current generated key</div>
            <div style={{ fontFamily: "monospace", fontSize: 12, wordBreak: "break-all" }}>{generatedKey}</div>
            <div className="hint" style={{ fontSize: 11 }}>
              Сохрани этот ключ в IDE сейчас. Повторно сервер его не покажет.
            </div>
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
        {project.sources.map((source) => <SourceCard key={source.id} source={source} />)}
      </div>

      {showClearConfirm && (
        <ConfirmModal
          title="Clear Project Key"
          message="Очистить project key? После этого внешняя IDE потеряет доступ к file/search endpoints, пока ключ не будет установлен заново."
          confirmLabel={isClearing ? "Clearing…" : "Clear"}
          onConfirm={async () => {
            await clearKey();
            setGeneratedKey(null);
            setShowClearConfirm(false);
          }}
          onCancel={() => setShowClearConfirm(false)}
        />
      )}
    </div>
  );
}

function CreateProjectCard({
  onCreated,
}: {
  onCreated: (projectId: string) => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const { mutateAsync: createProject, isPending } = useCreateProject();

  async function handleCreate() {
    const trimmedName = name.trim();
    const resolvedSlug = (slug.trim() || slugifyProjectName(trimmedName)).slice(0, 80);
    if (!trimmedName || !resolvedSlug) return;
    const project = await createProject({
      name: trimmedName,
      slug: resolvedSlug,
      description: description.trim() || undefined,
    });
    onCreated(project.id);
    setName("");
    setSlug("");
    setDescription("");
  }

  return (
    <div className="mini-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="item-title">Create Project</div>
      <input
        className="field"
        placeholder="Project name"
        value={name}
        onChange={(e) => {
          const nextName = e.target.value;
          setName(nextName);
          if (!slug.trim()) {
            setSlug(slugifyProjectName(nextName));
          }
        }}
      />
      <input
        className="field"
        placeholder="project-slug"
        value={slug}
        onChange={(e) => setSlug(slugifyProjectName(e.target.value))}
      />
      <textarea
        className="field"
        placeholder="Description (optional)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={3}
        style={{ resize: "vertical", minHeight: 72 }}
      />
      <button
        className="btn"
        disabled={isPending || !name.trim() || !slug.trim()}
        onClick={handleCreate}
      >
        {isPending ? "Creating…" : "Create Project"}
      </button>
    </div>
  );
}

export function RagProjectsPage() {
  const params = new URLSearchParams(window.location.search);
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(params.get("projectId"));
  const { data: projects = [], isLoading } = useRagProjects();
  const { data: selectedProject } = useRagProject(selectedId);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((project) =>
      [project.name, project.slug, project.description || ""].some((value) =>
        value.toLowerCase().includes(q),
      ),
    );
  }, [filter, projects]);

  const summary = useMemo(() => filtered.reduce((acc, project) => ({
    projects: acc.projects + 1,
    sources: acc.sources + project.sourceCount,
    files: acc.files + project.indexedFileCount,
    chunks: acc.chunks + project.chunkCount,
  }), { projects: 0, sources: 0, files: 0, chunks: 0 }), [filtered]);

  const activeProject = selectedProject || filtered.find((item) => item.projectId === selectedId) || filtered[0] || null;

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden", background: "var(--bg)" }}>
      <div style={{ width: 420, borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "12px 20px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 12 }}>
          <a href="/" style={{ color: "var(--text-muted)", fontSize: 13, textDecoration: "none" }}>← Назад</a>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>RAG Projects</h2>
        </div>

        <div style={{ padding: "12px 20px", borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 10 }}>
          <CreateProjectCard onCreated={setSelectedId} />
          <div className="mini-card">
            <div className="kv-grid">
              <div className="kv-row"><div className="kv-label">Projects</div><div className="kv-value">{summary.projects}</div></div>
              <div className="kv-row"><div className="kv-label">Sources</div><div className="kv-value">{summary.sources}</div></div>
              <div className="kv-row"><div className="kv-label">Files</div><div className="kv-value">{summary.files}</div></div>
              <div className="kv-row"><div className="kv-label">Chunks</div><div className="kv-value">{summary.chunks}</div></div>
            </div>
          </div>
          <input
            className="field"
            placeholder="Фильтр по имени, slug, описанию…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
          {isLoading && <div className="hint" style={{ padding: 8 }}>Загрузка…</div>}
          {!isLoading && filtered.length === 0 && (
            <div className="hint" style={{ padding: 8 }}>
              Проектов пока нет. Создай проект выше, затем можно будет настроить project key и подключить IDE.
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {filtered.map((project) => (
              <button
                key={project.projectId}
                onClick={() => setSelectedId(project.projectId)}
                style={{
                  textAlign: "left",
                  border: "1px solid var(--border)",
                  background: activeProject?.projectId === project.projectId
                    ? "color-mix(in srgb, var(--accent) 10%, var(--surface))"
                    : "var(--surface)",
                  borderRadius: 12,
                  padding: 12,
                  cursor: "pointer",
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 14 }}>{project.name}</div>
                <div className="hint" style={{ marginTop: 2 }}>{project.slug}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                  <StatusPill status="ready" count={project.sourceStatuses.ready} />
                  {project.sourceStatuses.indexing > 0 && <StatusPill status="indexing" count={project.sourceStatuses.indexing} />}
                  {project.sourceStatuses.failed > 0 && <StatusPill status="failed" count={project.sourceStatuses.failed} />}
                </div>
                <div className="hint" style={{ marginTop: 8, fontSize: 11 }}>
                  files {project.indexedFileCount} · chunks {project.chunkCount} · updated {fmtDate(project.lastIndexedAt)}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
        {!activeProject && (
          <div className="placeholder-card empty">
            <p>Создай проект или выбери существующий слева.</p>
          </div>
        )}
        {activeProject && <ProjectOverview project={activeProject} />}
      </div>
    </div>
  );
}
