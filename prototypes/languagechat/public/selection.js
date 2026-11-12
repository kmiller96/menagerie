export function watch_selection(callback) {
  let captured = null;
  let nextId = 0;
  let selectionFrame = 0;
  let observedPopupContent = null;
  let previousReport = null;

  const popup = () => document.getElementById("translation-popup");
  const insidePopup = (target) => target instanceof Node && popup()?.contains(target);

  const resizeObserver = new ResizeObserver(() => reportPosition());
  const mutationObserver = new MutationObserver(() => observePopupContent());

  function observePopupContent() {
    const chat = document.querySelector('section[aria-label="Chat messages"]');
    if (captured && !chat?.contains(captured.range.startContainer)) dismiss();
    const content = popup()?.firstElementChild;
    if (content === observedPopupContent) return;
    if (observedPopupContent) resizeObserver.unobserve(observedPopupContent);
    observedPopupContent = content;
    if (!content) return;
    resizeObserver.observe(content);
    reportPosition();
  }

  function reportPosition() {
    if (!captured) return;

    const rect = captured.range.getBoundingClientRect();
    const popupElement = popup();
    const content = popupElement?.firstElementChild;
    const width = popupElement?.offsetWidth || Math.min(320, innerWidth - 16);
    const height = content?.offsetHeight || 90;
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - width / 2, innerWidth - width - 8),
    );
    const preferredTop = rect.top >= height + 16 ? rect.top - height - 8 : rect.bottom + 8;
    const top = Math.max(8, Math.min(preferredTop, innerHeight - height - 8));
    const current = [captured.text, left, top, captured.id];

    if (
      previousReport &&
      previousReport[0] === current[0] &&
      previousReport[1] === current[1] &&
      previousReport[2] === current[2] &&
      previousReport[3] === current[3]
    ) return;

    previousReport = current;
    callback(captured.text, left, top, captured.id);
  }

  function chooseSelection() {
    selectionFrame = 0;
    const selection = getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    if (popup()?.contains(document.activeElement)) return;

    const range = selection.getRangeAt(0);
    const bubbleFor = (node) =>
      (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)
        ?.closest("[data-translatable]");
    const start = bubbleFor(range.startContainer);
    const end = bubbleFor(range.endContainer);
    const chat = document.querySelector('section[aria-label="Chat messages"]');
    if (!start || start !== end || !chat?.contains(start)) return;

    const text = selection.toString().trim();
    if (!text) return;
    if (
      captured &&
      range.compareBoundaryPoints(Range.START_TO_START, captured.range) === 0 &&
      range.compareBoundaryPoints(Range.END_TO_END, captured.range) === 0
    ) return;

    captured = { range: range.cloneRange(), text, id: ++nextId };
    previousReport = null;
    reportPosition();
  }

  function cancelPendingSelection() {
    if (selectionFrame) cancelAnimationFrame(selectionFrame);
    selectionFrame = 0;
  }

  function scheduleSelection() {
    cancelPendingSelection();
    selectionFrame = requestAnimationFrame(chooseSelection);
  }

  function dismiss() {
    cancelPendingSelection();
    captured = null;
    previousReport = null;
    callback(null, 0, 0, 0);
  }

  function onPointerDown(event) {
    if (!insidePopup(event.target)) dismiss();
  }

  function onPointerUp(event) {
    const chat = document.querySelector('section[aria-label="Chat messages"]');
    if (!insidePopup(event.target) && event.target instanceof Node && chat?.contains(event.target)) {
      scheduleSelection();
    }
  }

  function onKeyDown(event) {
    if (event.key === "Escape") dismiss();
  }

  function onScrollOrResize(event) {
    if (!insidePopup(event.target)) reportPosition();
  }

  function resizeComposer() {
    const textarea = document.getElementById("message");
    if (textarea) resize_composer(textarea);
  }

  document.addEventListener("selectionchange", scheduleSelection);
  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("keydown", onKeyDown);
  addEventListener("scroll", onScrollOrResize, true);
  addEventListener("resize", onScrollOrResize);
  addEventListener("resize", resizeComposer);
  mutationObserver.observe(document.body, { childList: true, subtree: true });
  observePopupContent();

  return () => {
    cancelPendingSelection();
    resizeObserver.disconnect();
    mutationObserver.disconnect();
    document.removeEventListener("selectionchange", scheduleSelection);
    document.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointerup", onPointerUp);
    document.removeEventListener("keydown", onKeyDown);
    removeEventListener("scroll", onScrollOrResize, true);
    removeEventListener("resize", onScrollOrResize);
    removeEventListener("resize", resizeComposer);
  };
}

export function resize_composer(textarea) {
  textarea.style.height = "0px";
  const height = Math.min(textarea.scrollHeight, 160);
  textarea.style.height = `${height}px`;
  textarea.style.overflowY = textarea.scrollHeight > 160 ? "auto" : "hidden";
}
