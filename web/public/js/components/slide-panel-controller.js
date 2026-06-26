export function createSlidePanelController({
  state,
  el,
  renderSlidePanel,
}) {
  function closeSlidePanel() {
    state.slidePanel.open = false;
    state.slidePanel.kind = null;
    state.slidePanel.payload = null;
    renderSlidePanel();
  }

  function openSlidePanel(kind, payload = null) {
    state.slidePanel.open = true;
    state.slidePanel.kind = kind;
    state.slidePanel.payload = payload;
    renderSlidePanel();
  }

  return {
    closeSlidePanel,
    openSlidePanel,
  };
}
