import { escapeHtml } from "../utils.js";

export function createModalController({
  el,
  runUiTask,
}) {
  const modalState = {
    onSubmit: null,
  };

  function closeModal() {
    modalState.onSubmit = null;
    el("modal").classList.remove("open");
    el("modal").setAttribute("aria-hidden", "true");
    el("modal-overlay").classList.remove("open");
    el("modal-title").textContent = "Dialog";
    el("modal-subtitle").textContent = "";
    el("modal-body").innerHTML = "";
    el("modal-foot").innerHTML = "";
  }

  async function submitModal(getPayload) {
    if (!modalState.onSubmit) {
      closeModal();
      return;
    }

    const ok = await runUiTask(() => modalState.onSubmit(getPayload()));
    if (ok) {
      closeModal();
    }
  }

  function openModal({ title, subtitle = "", bodyHtml, footHtml, onSubmit = null }) {
    modalState.onSubmit = onSubmit;
    el("modal-title").textContent = title;
    el("modal-subtitle").textContent = subtitle;
    el("modal-body").innerHTML = bodyHtml;
    el("modal-foot").innerHTML = footHtml;
    el("modal").classList.add("open");
    el("modal").setAttribute("aria-hidden", "false");
    el("modal-overlay").classList.add("open");
  }

  function openProjectModal(onSubmit) {
    openModal({
      title: "New Project",
      subtitle: "Создание проекта без browser prompt.",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Project Details</div>
          <div class="panel-grid" style="margin-top: 12px;">
            <div class="form-grid">
              <div class="section-title">Name</div>
              <input id="modal-project-name" class="field" placeholder="Project name" />
            </div>
            <div class="form-grid">
              <div class="section-title">Slug</div>
              <input id="modal-project-slug" class="field" placeholder="project-slug" />
            </div>
            <div class="form-grid" style="grid-column: 1 / -1;">
              <div class="section-title">Description</div>
              <textarea id="modal-project-description" class="textarea" placeholder="Краткое описание проекта"></textarea>
            </div>
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Slug можно отредактировать вручную перед созданием.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Create Project</button>
        </div>
      `,
      onSubmit,
    });

    const nameField = el("modal-project-name");
    const slugField = el("modal-project-slug");
    nameField.addEventListener("input", () => {
      if (!slugField.dataset.edited) {
        slugField.value = nameField.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      }
    });
    slugField.addEventListener("input", () => {
      slugField.dataset.edited = "true";
    });
    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      name: nameField.value.trim(),
      slug: slugField.value.trim(),
      description: el("modal-project-description").value.trim(),
    })));
  }

  function openBranchRenameModal(branch, onSubmit) {
    openModal({
      title: "Rename Branch",
      subtitle: branch.title || "Branch",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Branch Title</div>
          <div class="form-grid" style="margin-top: 12px;">
            <input id="modal-branch-title" class="field" placeholder="Branch title" value="${escapeHtml(branch.title || "")}" />
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Название ветки должно быть не короче 2 символов.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Save</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      title: el("modal-branch-title").value.trim(),
    })));
  }

  function openChatCreateModal(onSubmit) {
    openModal({
      title: "Create Chat",
      subtitle: "Новый чат внутри текущего проекта.",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Chat Details</div>
          <div class="form-grid" style="margin-top: 12px;">
            <div class="section-title">Title</div>
            <input id="modal-chat-title" class="field" placeholder="New chat title" />
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Чат будет создан в выбранном проекте.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Create Chat</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      title: el("modal-chat-title").value.trim(),
    })));
  }

  function openBranchCreateModal(onSubmit) {
    openModal({
      title: "Create Branch",
      subtitle: "Новая ветка для выбранного чата.",
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Branch Details</div>
          <div class="form-grid" style="margin-top: 12px;">
            <div class="section-title">Title</div>
            <input id="modal-new-branch-title" class="field" placeholder="New branch title" />
          </div>
        </div>
      `,
      footHtml: `
        <div class="hint">Ветка будет создана в текущем чате.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">Create Branch</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({
      title: el("modal-new-branch-title").value.trim(),
    })));
  }

  function openConfirmModal({ title, subtitle = "", message, confirmLabel = "Confirm", onSubmit }) {
    openModal({
      title,
      subtitle,
      bodyHtml: `
        <div class="mini-card">
          <div class="item-title">Confirmation</div>
          <div class="hint" style="margin-top: 8px;">${escapeHtml(message)}</div>
        </div>
      `,
      footHtml: `
        <div class="hint">Действие будет выполнено сразу после подтверждения.</div>
        <div class="row">
          <button id="modal-cancel" class="btn secondary">Cancel</button>
          <button id="modal-submit" class="btn">${escapeHtml(confirmLabel)}</button>
        </div>
      `,
      onSubmit,
    });

    el("modal-cancel").addEventListener("click", closeModal);
    el("modal-submit").addEventListener("click", () => submitModal(() => ({})));
  }

  return {
    closeModal,
    openBranchCreateModal,
    openBranchRenameModal,
    openChatCreateModal,
    openConfirmModal,
    openModal,
    openProjectModal,
    submitModal,
  };
}
