import { useEffect, useMemo, useState } from "react";
import { useBranches, useUpdateBranchMemory } from "@/hooks/useBranches";
import { useAppStore } from "@/store";

function prettyJson(value: unknown, fallback: string) {
  if (value === undefined) return fallback;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return fallback;
  }
}

export function BranchMemorySlide({ payload }: { payload: Record<string, unknown> }) {
  const { selectedChatId, selectedBranchId, closeSlidePanel } = useAppStore();
  const targetBranchId = String(payload.branchId || selectedBranchId || "").trim();
  const { data: branches = [] } = useBranches(selectedChatId);
  const branch = useMemo(
    () => branches.find((item) => item.id === targetBranchId),
    [branches, targetBranchId],
  );
  const { mutateAsync: saveBranchMemory, isPending } = useUpdateBranchMemory();

  const [goal, setGoal] = useState(String(branch?.workingMemoryGoal ?? ""));
  const [currentTask, setCurrentTask] = useState(String(branch?.workingMemoryCurrentTask ?? ""));
  const [summary, setSummary] = useState(String(branch?.shortTermSummary ?? ""));
  const [constraintsText, setConstraintsText] = useState(prettyJson(branch?.workingMemoryConstraintsJson ?? [], "[]"));
  const [decisionsText, setDecisionsText] = useState(prettyJson(branch?.workingMemoryDecisionsJson ?? [], "[]"));
  const [factsText, setFactsText] = useState(prettyJson(branch?.workingMemoryFactsJson ?? {}, "{}"));
  const [notesText, setNotesText] = useState(prettyJson(branch?.workingMemoryNotesJson ?? [], "[]"));
  const [errorText, setErrorText] = useState("");

  useEffect(() => {
    setGoal(String(branch?.workingMemoryGoal ?? ""));
    setCurrentTask(String(branch?.workingMemoryCurrentTask ?? ""));
    setSummary(String(branch?.shortTermSummary ?? ""));
    setConstraintsText(prettyJson(branch?.workingMemoryConstraintsJson ?? [], "[]"));
    setDecisionsText(prettyJson(branch?.workingMemoryDecisionsJson ?? [], "[]"));
    setFactsText(prettyJson(branch?.workingMemoryFactsJson ?? {}, "{}"));
    setNotesText(prettyJson(branch?.workingMemoryNotesJson ?? [], "[]"));
    setErrorText("");
  }, [branch]);

  if (!branch) {
    return <div style={{ padding: 16 }} className="hint">Ветка не найдена.</div>;
  }

  const save = async () => {
    try {
      const constraints = JSON.parse(constraintsText || "[]");
      const decisions = JSON.parse(decisionsText || "[]");
      const facts = JSON.parse(factsText || "{}");
      const notes = JSON.parse(notesText || "[]");

      if (!Array.isArray(constraints) || !Array.isArray(decisions) || !Array.isArray(notes) || !facts || Array.isArray(facts) || typeof facts !== "object") {
        throw new Error("Constraints/Decisions/Notes должны быть массивами, Facts должен быть объектом.");
      }

      await saveBranchMemory({
        branchId: branch.id,
        workingMemoryGoal: goal.trim(),
        workingMemoryCurrentTask: currentTask.trim(),
        shortTermSummary: summary.trim(),
        workingMemoryConstraintsJson: constraints,
        workingMemoryDecisionsJson: decisions,
        workingMemoryFactsJson: facts as Record<string, unknown>,
        workingMemoryNotesJson: notes,
      });
      closeSlidePanel();
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : "Не удалось сохранить память ветки.");
    }
  };

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="mini-card">
        <div className="item-title">{branch.title || branch.name || "Ветка"}</div>
        <div className="hint" style={{ marginTop: 6 }}>Рабочая память этой ветки попадает в контекст следующего run.</div>
      </div>

      <TextAreaField label="Goal" value={goal} onChange={setGoal} rows={4} />
      <TextAreaField label="Current Task" value={currentTask} onChange={setCurrentTask} rows={4} />
      <TextAreaField label="Recent Summary" value={summary} onChange={setSummary} rows={5} />
      <TextAreaField label="Constraints JSON[]" value={constraintsText} onChange={setConstraintsText} rows={6} mono />
      <TextAreaField label="Decisions JSON[]" value={decisionsText} onChange={setDecisionsText} rows={6} mono />
      <TextAreaField label="Facts JSON{}" value={factsText} onChange={setFactsText} rows={6} mono />
      <TextAreaField label="Notes JSON[]" value={notesText} onChange={setNotesText} rows={6} mono />

      {errorText && (
        <div className="placeholder-card empty" style={{ color: "#fda4af", borderColor: "rgba(244, 63, 94, 0.35)" }}>
          {errorText}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Отмена</button>
        <button className="btn" onClick={save} disabled={isPending}>
          {isPending ? "Сохраняем…" : "Сохранить"}
        </button>
      </div>
    </div>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
  rows,
  mono = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows: number;
  mono?: boolean;
}) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="section-title">{label}</div>
      <textarea
        className="textarea"
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: "100%",
          resize: "vertical",
          boxSizing: "border-box",
          fontFamily: mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "inherit",
        }}
      />
    </label>
  );
}
