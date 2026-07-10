import { useState, type FormEvent } from "react";
import { useCreateProject } from "@/hooks/useProjects";
import { useAppStore } from "@/store";

function slugifyProjectName(value: string) {
  const transliteration: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh",
    з: "z", и: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o",
    п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c",
    ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  };
  const normalized = value
    .trim()
    .toLowerCase()
    .split("")
    .map((character) => transliteration[character] ?? character)
    .join("");

  return normalized
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function CreateProjectSlide() {
  const closeSlidePanel = useAppStore((state) => state.closeSlidePanel);
  const { mutateAsync: createProject, isPending } = useCreateProject();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const resolvedSlug = slugifyProjectName(slug || trimmedName);
    if (!trimmedName || !resolvedSlug || isPending) return;

    setError("");
    try {
      await createProject({
        name: trimmedName,
        slug: resolvedSlug,
        description: description.trim() || undefined,
      });
      closeSlidePanel();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось создать проект.");
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}
    >
      <div className="mini-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <div className="section-title" style={{ marginBottom: 5 }}>Название</div>
          <input
            className="field"
            value={name}
            autoFocus
            maxLength={120}
            placeholder="Новый проект"
            onChange={(event) => {
              const nextName = event.target.value;
              setName(nextName);
              if (!slugEdited) setSlug(slugifyProjectName(nextName));
            }}
          />
        </div>

        <div>
          <div className="section-title" style={{ marginBottom: 5 }}>Slug</div>
          <input
            className="field"
            value={slug}
            maxLength={80}
            placeholder="new-project"
            onChange={(event) => {
              setSlugEdited(true);
              setSlug(slugifyProjectName(event.target.value));
            }}
          />
          <div className="hint" style={{ marginTop: 5 }}>
            Латинские буквы, цифры и дефисы.
          </div>
        </div>

        <div>
          <div className="section-title" style={{ marginBottom: 5 }}>Описание</div>
          <textarea
            className="field"
            value={description}
            rows={5}
            maxLength={2000}
            placeholder="Краткое описание проекта (необязательно)"
            onChange={(event) => setDescription(event.target.value)}
            style={{ resize: "vertical", minHeight: 100 }}
          />
        </div>

        {error && <div style={{ color: "var(--danger, #ef4444)", fontSize: 12 }}>{error}</div>}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn secondary" onClick={closeSlidePanel} disabled={isPending}>
            Отмена
          </button>
          <button type="submit" className="btn" disabled={isPending || !name.trim() || !slug.trim()}>
            {isPending ? "Создание…" : "Создать проект"}
          </button>
        </div>
      </div>
    </form>
  );
}
