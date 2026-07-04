import { useAppStore } from "@/store";
import { useWorkspaceFile } from "@/hooks/useWorkspaceTree";

export function WorkspaceFileDetailSlide({ payload }: { payload: Record<string, unknown> }) {
  const { selectedProjectId } = useAppStore();
  const filePath = typeof payload.path === "string" ? payload.path : null;
  const { data, isLoading, error } = useWorkspaceFile(selectedProjectId, filePath);

  return (
    <div style={{ padding: 16, display: "grid", gap: 12 }}>
      <div>
        <div className="section-label">Файл</div>
        <div style={{ fontSize: 12, wordBreak: "break-all", opacity: 0.8 }}>{filePath ?? "—"}</div>
      </div>

      {isLoading && <div className="hint">Загрузка содержимого…</div>}

      {error && (
        <div className="placeholder-card empty">
          <p style={{ fontSize: 13, opacity: 0.7 }}>Не удалось загрузить файл.</p>
        </div>
      )}

      {data && (
        <>
          <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
            <div><strong>Source:</strong> {data.source}</div>
            <div><strong>Exists:</strong> {data.exists ? "yes" : "no"}</div>
          </div>
          <pre
            style={{
              margin: 0,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontSize: 12,
              lineHeight: 1.5,
              padding: 12,
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "rgba(255,255,255,0.03)",
              minHeight: 240,
            }}
          >
            {data.contentText || " "}
          </pre>
        </>
      )}
    </div>
  );
}
