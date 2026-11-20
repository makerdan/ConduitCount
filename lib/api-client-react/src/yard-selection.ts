import { beginProcess } from "./process-trace";

// Requests use the context accepted by this document, never a live storage read.
// A tab may deliberately keep its Yard while another tab selects a different one.
export const yardSelectionKey = "pipeyard.activeWorkspaceId";
const tabKey = "pipeyard.tabWorkspaceId";
let initialized = false;
let selected: string | null = null;
let writesBlocked = false;
let changing = false;

export function getSelectedYard(): string | null {
  if (!initialized && typeof window !== "undefined") {
    const tab = window.sessionStorage.getItem(tabKey);
    selected = tab === null ? window.localStorage.getItem(yardSelectionKey) : JSON.parse(tab);
    initialized = true;
  }
  return selected;
}

export function blockYardWrites(blocked: boolean) { writesBlocked = blocked; }

export function assertYardWriteAllowed() {
  if (writesBlocked || changing) {
    throw new Error("Yard selection changed. Keep this Yard or review your unsaved work before saving.");
  }
}

export function keepSelectedYard() {
  const trace = beginProcess("yard-selection");
  trace("start");
  window.sessionStorage.setItem(tabKey, JSON.stringify(getSelectedYard()));
  writesBlocked = false;
  trace("draft-updated", "draft");
}

// Reload is intentional: query keys and in-memory drafts must never cross Yards.
// Keep the old scope pinned until the document is replaced, including late callbacks.
export function commitYardSelection(next: string | null, publish = true) {
  const trace = beginProcess("yard-selection");
  trace("start");
  changing = true;
  window.sessionStorage.setItem(tabKey, JSON.stringify(next));
  if (publish) {
    if (next) window.localStorage.setItem(yardSelectionKey, next);
    else window.localStorage.removeItem(yardSelectionKey);
  }
  trace("draft-updated", "draft");
  window.location.assign(window.location.pathname.replace(/\/sessions\/[^/]+\/?$/, "/sessions"));
}

export function resetYardSelection() {
  selected = null;
  initialized = true;
  window.sessionStorage.removeItem(tabKey);
  window.localStorage.removeItem(yardSelectionKey);
}
