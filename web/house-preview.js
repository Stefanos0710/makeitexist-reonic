const storageKey = "reonic-house-previews-v1";
const maxAge = 7 * 24 * 60 * 60 * 1000;
const maxEntries = 12;

function readPreviews() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    return {};
  }
}

function savePreview(id, preview) {
  try {
    const cutoff = Date.now() - maxAge;
    const recent = Object.entries(readPreviews())
      .filter(([other, entry]) => other !== id && entry?.savedAt > cutoff)
      .sort(([, a], [, b]) => b.savedAt - a.savedAt)
      .slice(0, maxEntries - 1);
    localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries([[id, preview], ...recent])));
  } catch {
    // Restricted or full browser storage should never prevent a preview from opening.
  }
}

export async function showHousePreview({ id, version, url }) {
  const host = document.querySelector("main");
  const status = document.querySelector("#status");
  const footer = document.querySelector("footer");

  const show = ({ image, credits }) => {
    if (image) {
      const thumbnail = document.createElement("img");
      thumbnail.alt = "3D view of the property";
      thumbnail.src = image;
      host.prepend(thumbnail);
    }
    footer.textContent = credits;
    status.remove();
  };

  const load = async () => {
    const saved = readPreviews()[id];
    if (saved?.version === version && Date.now() - saved.savedAt < maxAge && saved.image?.startsWith("data:image/")) {
      show(saved);
      return;
    }

    const [response, { renderHousePreview }] = await Promise.all([fetch(url), import("/viewer3d.js")]);
    if (!response.ok) throw new Error("Property geometry unavailable");
    const data = await response.json();
    const source = renderHousePreview(data, host, { snapshot: true });
    const credits = [data.sample && "Example house", source.lod2 && "Geometry © LDBV (CC BY 4.0)", source.solar && "Source: Includes solar data from Google",
      source.streetView && "Facade estimate from Google Street View"].filter(Boolean).join(" · ");
    const preview = { image: source.image, credits, version, savedAt: Date.now() };
    show(preview);
    if (preview.image) savePreview(id, preview);
  };

  try {
    // The projects list and the visit may open the same preview at the same time.
    if (navigator.locks) await navigator.locks.request(`${storageKey}:${id}`, load);
    else await load();
  } catch {
    host.querySelector("canvas")?.remove();
    status.textContent = "The property model could not load.";
  }
}
