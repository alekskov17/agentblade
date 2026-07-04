import { useState } from "react";
import { useProjects } from "@/hooks/useProjects";
import { useSaveProjectMemory } from "@/hooks/useProjects";
import { useAppStore } from "@/store";

export function MemorySettingsSlide() {
  const { selectedProjectId, closeSlidePanel } = useAppStore();
  const { data: projects = [] } = useProjects();
  const project = projects.find((p) => p.id === selectedProjectId);
  const { mutateAsync: saveMemory, isPending } = useSaveProjectMemory(selectedProjectId);

  const mem = project?.projectMemory ?? {};
  const profile = mem.profileJson ?? {};
  const prefs = mem.preferencesJson ?? {};

  const [form, setForm] = useState({
    projectBrief: String(profile.projectBrief ?? ""),
    promptNotes: String(profile.promptNotes ?? ""),
    invariants: String(profile.invariants ?? ""),
    workingRules: String(prefs.workingRules ?? ""),
    responseStyle: String(prefs.responseStyle ?? ""),
  });

  const field = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    await saveMemory({
      profileJson: {
        projectBrief: form.projectBrief,
        promptNotes: form.promptNotes,
        invariants: form.invariants,
      },
      preferencesJson: {
        ...prefs,
        workingRules: form.workingRules,
        responseStyle: form.responseStyle,
      },
    });
    closeSlidePanel();
  };

  if (!project) return <div style={{ padding: 16 }} className="hint">Проект не выбран.</div>;

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      {(["projectBrief", "promptNotes", "invariants", "workingRules", "responseStyle"] as const).map((key) => (
        <div key={key}>
          <div className="section-title" style={{ marginBottom: 4 }}>{sectionLabel(key)}</div>
          <textarea
            className="textarea"
            rows={4}
            value={form[key]}
            onChange={field(key)}
            placeholder={sectionPlaceholder(key)}
            style={{ width: "100%", resize: "vertical", boxSizing: "border-box" }}
          />
        </div>
      ))}

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
        <button className="btn secondary" onClick={closeSlidePanel}>Отмена</button>
        <button className="btn" onClick={save} disabled={isPending}>
          {isPending ? "Сохраняем…" : "Save Memory"}
        </button>
      </div>
    </div>
  );
}

function sectionLabel(key: string): string {
  return {
    projectBrief: "Project Brief",
    promptNotes: "Prompt Notes",
    invariants: "Invariants",
    workingRules: "Working Rules",
    responseStyle: "Response Style",
  }[key] ?? key;
}

function sectionPlaceholder(key: string): string {
  return {
    projectBrief: "Кратко опиши проект и контекст для агента",
    promptNotes: "Что агент должен помнить постоянно",
    invariants: "Ненарушаемые правила (по одному на строку)",
    workingRules: "Правила работы агента по проекту",
    responseStyle: "Предпочтительный стиль и формат ответов",
  }[key] ?? "";
}
