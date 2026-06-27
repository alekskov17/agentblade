import { escapeHtml } from "../utils.js";

export function renderMessageCard(message) {
  return `
    <div class="message ${escapeHtml(message.role)} ${escapeHtml(message.kind || "message")}" data-message-id="${message.id}">
      <div class="message-body">${escapeHtml(message.contentText)}</div>
      <div class="message-footer">
        <div class="message-meta">${message.createdAt ? new Date(message.createdAt).toLocaleString() : ""} | kind: ${escapeHtml(message.kind || "message")} | run: ${message.runId || "manual"}</div>
        <div class="message-actions">
          <button class="icon-btn" data-message-copy="${message.id}" title="Copy text">
            <i data-lucide="copy"></i>
          </button>
          <button class="icon-btn" data-message-open="${message.id}" title="Open message">
            <i data-lucide="maximize-2"></i>
          </button>
          <button class="icon-btn" data-message-fork="${message.id}" title="Create new chat from message">
            <i data-lucide="git-branch"></i>
          </button>
          <button class="icon-btn danger" data-message-delete="${message.id}" title="Delete message">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      </div>
    </div>
  `;
}
