/**
 * Canonical TypeScript Design Tokens for Reonic Site Visit Copilot.
 * Import these in any UI screen or pass them to AI UI agents so every team
 * domain (Roof, Electrical, Site Geo, Voice) stays 100% visually unified.
 */
export const REONIC_COLORS = {
  brand: {
    navy: "#071B71",
    navyDeep: "#04104A",
    royal: "#13288A",
    royalHover: "#1C36AD",
    blueSoft: "#E6ECFF",
    blueBorder: "#C7D4F5",
  },
  gold: {
    base: "#FFC043",
    deep: "#D4920E",
    soft: "#FFF6DC",
    border: "#F3C85C",
  },
  surface: {
    canvas: "#F2F5FC",
    card: "#FFFFFF",
    subtle: "#EAF0FB",
  },
  text: {
    primary: "#071B71",
    secondary: "#394B82",
    muted: "#6677A8",
    onNavy: "#FFFFFF",
    onNavyMuted: "#B7C6F5",
  },
  status: {
    confirmed: "#16A34A",
    confirmedDeep: "#117A37",
    confirmedSoft: "#E7F9EE",
    danger: "#DC2626",
    dangerDeep: "#A31818",
    dangerSoft: "#FEE8E8",
  },
} as const;

/**
 * Icon Standard: @phosphor-icons/react with weight="bold" by default.
 * Heavy, rounded strokes guarantee outdoor readability & touch confidence.
 */
export const ICON_DEFAULTS = {
  weight: "bold" as const,
  sizes: {
    sm: 18,
    md: 22,
    lg: 26,
    fab: 30,
  },
} as const;
