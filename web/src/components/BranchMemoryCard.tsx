import { useMemo } from "react";
import { useBranches } from "@/hooks/useBranches";
import { useAppStore } from "@/store";

export function BranchMemoryCard() {
  const { selectedChatId, selectedBranchId, openSlidePanel } = useAppStore();
  const { data: branches = [] } = useBranches(selectedChatId);

  const branch = useMemo(
    () => branches.find((item) => item.id === selectedBranchId) ?? null,
    [branches, selectedBranchId],
  );

  if (!branch) {
    return null;
  }

  const constraints = Array.isArray(branch.workingMemoryConstraintsJson)
    ? branch.workingMemoryConstraintsJson
    : [];
  const decisions = Array.isArray(branch.workingMemoryDecisionsJson)
    ? branch.workingMemoryDecisionsJson
    : [];
  const notes = Array.isArray(branch.workingMemoryNotesJson)
    ? branch.workingMemoryNotesJson
    : [];
  const clarifiedTerms = Array.isArray(branch.workingMemoryFactsJson?.clarifiedTerms)
    ? branch.workingMemoryFactsJson?.clarifiedTerms
    : [];

  return (
    <div className="mini-card" style={{ marginTop: 12, marginBottom: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div className="item-title">Память ветки</div>
        <button className="btn secondary" style={{ fontSize: 11, padding: "4px 8px", minHeight: "unset" }} onClick={() => openSlidePanel("branch-memory", { branchId: branch.id })}>
          Открыть
        </button>
      </div>
      <div className="kv-grid" style={{ marginTop: 8 }}>
        <div className="kv-row"><div className="kv-label">Goal</div><div className="kv-value">{branch.workingMemoryGoal || "—"}</div></div>
        <div className="kv-row"><div className="kv-label">Current</div><div className="kv-value">{branch.workingMemoryCurrentTask || "—"}</div></div>
        <div className="kv-row"><div className="kv-label">Constraints</div><div className="kv-value">{constraints.length}</div></div>
        <div className="kv-row"><div className="kv-label">Terms</div><div className="kv-value">{clarifiedTerms.length}</div></div>
        <div className="kv-row"><div className="kv-label">Decisions</div><div className="kv-value">{decisions.length}</div></div>
        <div className="kv-row"><div className="kv-label">Notes</div><div className="kv-value">{notes.length}</div></div>
      </div>
      {branch.shortTermSummary && (
        <div className="hint" style={{ marginTop: 8, lineHeight: 1.5 }}>
          {branch.shortTermSummary}
        </div>
      )}
    </div>
  );
}
