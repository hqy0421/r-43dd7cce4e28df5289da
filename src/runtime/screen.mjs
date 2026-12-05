import { locales, screens } from "../contract/lightbox.mjs";
import { resolveMessageParts } from "./messages.mjs";

// Append resolved message segments to an element. Template literals become
// text nodes; every parameter becomes its own <bdi dir="auto"> island.
// The island isolates the value from the sentence's base direction and lets
// the value's first strong character decide its reading direction, while the
// element's text content stays exactly the parameter's logical characters
// (selection, copy and textContent are unchanged).
export function appendMessageSegments(element, segments) {
  const doc = element.ownerDocument;
  for (const segment of segments) {
    if (segment.kind === "text") {
      element.append(doc.createTextNode(segment.text));
    } else {
      const island = doc.createElement("bdi");
      island.setAttribute("dir", "auto");
      island.dataset.parameter = segment.name;
      island.textContent = segment.text;
      element.append(island);
    }
  }
}

export function renderScreen(container, catalog, scene, onNavigate) {
  const doc = container.ownerDocument;
  const { screen, width, args, confirmed = false } = scene;
  const panel = doc.createElement("article");
  panel.className = "lightbox";
  panel.style.inlineSize = width + "px";
  panel.dir = locales[catalog.locale].dir;
  panel.lang = catalog.locale;
  panel.dataset.screen = screen;
  for (const slot of screens[screen].slots) {
    if (slot.afterConfirm && !confirmed) continue;
    const node = doc.createElement(slot.element);
    const result = resolveMessageParts(catalog, slot.key, args);
    node.lang = result.locale;
    node.dir = result.dir;
    node.dataset.slot = slot.name;
    node.dataset.key = slot.key;
    node.dataset.branch = result.branch;
    node.dataset.origin = result.origin;
    appendMessageSegments(node, result.segments);
    if (slot.element === "button") {
      node.type = "button";
      node.addEventListener("click", () => {
        if (slot.next) onNavigate(slot.next);
        if (slot.confirm) renderScreen(container, catalog, { ...scene, confirmed: true }, onNavigate);
      });
    }
    panel.append(node);
    if (slot.name === "album-title") {
      const swatches = doc.createElement("div");
      swatches.className = "contact-strip";
      swatches.setAttribute("aria-hidden", "true");
      swatches.append(doc.createElement("i"), doc.createElement("i"), doc.createElement("i"));
      panel.append(swatches);
    }
  }
  container.replaceChildren(panel);
  return panel;
}
