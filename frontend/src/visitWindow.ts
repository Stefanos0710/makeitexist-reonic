export const phoneContentParam = "phone-preview-content";

function findVisitWindow() {
  if (new URLSearchParams(location.search).has(phoneContentParam)) {
    try {
      if (window.parent.location.origin === location.origin) return window.parent;
    } catch {
      // An app embedded by another origin keeps its own navigation.
    }
  }
  return window;
}

export const visitWindow = findVisitWindow();
