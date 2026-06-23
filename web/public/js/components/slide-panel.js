export function clearSlidePanelLayout(elements) {
  elements.panel.classList.remove("open");
  elements.overlay.classList.remove("open");
  elements.body.innerHTML = "";
  elements.foot.innerHTML = "";
}

export function applySlidePanelLayout(elements, config) {
  elements.title.textContent = config.title || "Panel";
  elements.subtitle.textContent = config.subtitle || "";
  elements.body.innerHTML = config.bodyHtml || "";
  elements.foot.innerHTML = config.footerHtml || "";
  elements.panel.classList.add("open");
  elements.overlay.classList.add("open");
}
