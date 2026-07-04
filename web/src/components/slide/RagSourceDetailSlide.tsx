import { useAppStore } from "@/store";
import { useRagSources, useRagSourceFiles, useEnqueueRagIndex, useRagSourceDetail } from "@/hooks/useRagSources";

export function RagSourceDetailSlide({ payload }: { payload: Record<string, unknown> }) {
  const sourceId = payload.sourceId as string | undefined;
  const { selectedProjectId, openSlidePanel } = useAppStore();

  const { data: sources = [] } = useRagSources(selectedProjectId);
  const source = sources.find((s) => s.id === sourceId);
  const { data: detail } = useRagSourceDetail(sourceId ?? null);

  const { data: files = [], isLoading } = useRagSourceFiles(sourceId ?? null);
  const { mutate: enqueueIndex, isPending } = useEnqueueRagIndex();

  if (!sourceId || !source) {
    return <div style={{ padding: 16 }} className="hint">Source not found.</div>;
  }

  const byExtension = files.reduce<Record<string, number>>((acc, f) => {
    const ext = f.path.split(".").pop() ?? "other";
    acc[ext] = (acc[ext] ?? 0) + 1;
    return acc;
  }, {});
  const byReason = detail?.diagnostics.byReason ?? {};

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">Status</div><div className="kv-value">{source.status}</div></div>
          <div className="kv-row"><div className="kv-label">Indexed</div><div className="kv-value">{detail?.diagnostics.indexedCount ?? files.length}</div></div>
          <div className="kv-row"><div className="kv-label">Discovered</div><div className="kv-value">{detail?.diagnostics.discoveredCount ?? "—"}</div></div>
          <div className="kv-row"><div className="kv-label">Skipped</div><div className="kv-value">{detail?.diagnostics.skippedCount ?? "—"}</div></div>
          <div className="kv-row"><div className="kv-label">Pending</div><div className="kv-value">{detail?.diagnostics.pendingCount ?? "—"}</div></div>
          <div className="kv-row"><div className="kv-label">Kind</div><div className="kv-value">{source.kind}</div></div>
          {source.lastIndexedAt && (
            <div className="kv-row">
              <div className="kv-label">Last indexed</div>
              <div className="kv-value">{new Date(source.lastIndexedAt).toLocaleString()}</div>
            </div>
          )}
        </div>
        <div className="hint" style={{ marginTop: 8, fontSize: 11, wordBreak: "break-all" }}>
          {source.rootPath}
        </div>
        {detail?.diagnostics.rootResolvedPath && (
          <div className="hint" style={{ marginTop: 4, fontSize: 11, wordBreak: "break-all" }}>
            resolved: {detail.diagnostics.rootResolvedPath}
          </div>
        )}
        {source.status === "failed" && source.lastErrorText && (
          <div style={{ fontSize: 11, color: "#ef4444", marginTop: 6 }}>{source.lastErrorText}</div>
        )}
        {detail?.diagnostics.errorText && (
          <div style={{ fontSize: 11, color: "#ef4444", marginTop: 6 }}>{detail.diagnostics.errorText}</div>
        )}
      </div>

      {Object.keys(byExtension).length > 0 && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 6 }}>By extension</div>
          <div className="kv-grid">
            {Object.entries(byExtension).sort((a, b) => b[1] - a[1]).map(([ext, count]) => (
              <div key={ext} className="kv-row">
                <div className="kv-label">.{ext}</div>
                <div className="kv-value">{count}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {Object.keys(byReason).length > 0 && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 6 }}>Skipped / pending reasons</div>
          <div className="kv-grid">
            {Object.entries(byReason).sort((a, b) => b[1] - a[1]).map(([reason, count]) => (
              <div key={reason} className="kv-row">
                <div className="kv-label">{reason}</div>
                <div className="kv-value">{count}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mini-card">
        <div className="item-title" style={{ marginBottom: 8 }}>Indexed files</div>
        {isLoading && <div className="hint">Loading…</div>}
        {!isLoading && files.length === 0 && (
          <div className="hint">No files indexed yet. Run indexing first.</div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 320, overflowY: "auto" }}>
          {files.map((f) => (
            <div key={f.path} style={{ fontSize: 11, padding: "3px 0",
              borderBottom: "1px solid var(--border)", wordBreak: "break-all" }}>
              {f.path}
            </div>
          ))}
        </div>
      </div>

      {!!detail?.diagnostics.pending.length && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 8 }}>Eligible but not indexed</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 180, overflowY: "auto" }}>
            {detail.diagnostics.pending.map((f) => (
              <div key={f.path} style={{ fontSize: 11, padding: "3px 0", borderBottom: "1px solid var(--border)", wordBreak: "break-all" }}>
                <div>{f.path}</div>
                <div className="hint">{f.reason}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!!detail?.diagnostics.skipped.length && (
        <div className="mini-card">
          <div className="item-title" style={{ marginBottom: 8 }}>Skipped files</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 220, overflowY: "auto" }}>
            {detail.diagnostics.skipped.map((f) => (
              <div key={f.path} style={{ fontSize: 11, padding: "3px 0", borderBottom: "1px solid var(--border)", wordBreak: "break-all" }}>
                <div>{f.path}</div>
                <div className="hint">{f.reason}{f.sizeBytes ? ` • ${f.sizeBytes} bytes` : ""}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", paddingTop: 4 }}>
        <button className="btn secondary"
          onClick={() => openSlidePanel("rag-sources")}>
          ← Back
        </button>
        <button className="btn"
          disabled={source.status === "indexing" || isPending}
          onClick={() => enqueueIndex(source.id)}>
          {source.status === "indexing" || isPending ? "Indexing…" : "Re-index"}
        </button>
      </div>
    </div>
  );
}
