/** CSS color tokens are defined in tokens.css. These values label the UI Kit's swatches. */
export const REONIC_SWATCHES = [
  { name: "Paper", role: "Cards and sheets", color: "var(--color-paper)" },
  { name: "Canvas", role: "Page background", color: "var(--color-canvas)" },
  { name: "Ink", role: "Headings and body text", color: "var(--color-ink)" },
  { name: "Action blue", role: "Primary actions", color: "var(--color-action)" },
  { name: "Indigo", role: "Links and focus", color: "var(--color-link)" },
  { name: "Amber", role: "AI estimates and retakes", color: "var(--color-amber-soft)" },
  { name: "Green", role: "Confirmed answers", color: "var(--color-green-soft)" },
  { name: "Red", role: "Conflicts and recording", color: "var(--color-red-soft)" },
] as const;
