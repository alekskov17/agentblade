import { useAppStore } from "@/store";
import type { Message } from "@/types";

interface Props {
  payload: Record<string, unknown>;
}

export function MessageDetailSlide({ payload }: Props) {
  const { closeSlidePanel } = useAppStore();
  const msg = payload as unknown as Message & { seqNo?: number };

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mini-card">
        <div className="kv-grid">
          <div className="kv-row"><div className="kv-label">Role</div><div className="kv-value">{msg.role}</div></div>
          {msg.seqNo != null && (
            <div className="kv-row"><div className="kv-label">Seq</div><div className="kv-value">{msg.seqNo}</div></div>
          )}
          <div className="kv-row"><div className="kv-label">Run</div><div className="kv-value">{msg.runId ?? "manual"}</div></div>
          <div className="kv-row"><div className="kv-label">Kind</div><div className="kv-value">{msg.kind ?? "message"}</div></div>
        </div>
      </div>

      <div className="preview-box" style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>
        {msg.contentText || ""}
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Close</button>
      </div>
    </div>
  );
}
