/** Lena's voice orb: a living gradient sphere. Calm when idle, green-tinted while listening, faster + pulsing while speaking. */
type Mood = "speaking" | "listening" | "idle";

export function LenaAvatar({ size = 44, mood = "idle" }: { size?: number; mood?: Mood }) {
  const colors = mood === "listening"
    ? "conic-gradient(from 0deg, #6ee7b7, #a5f3fc, #d1fae5, #34d399, #6ee7b7)"
    : "conic-gradient(from 0deg, #a78bfa, #7dd3fc, #f9a8d4, #c4b5fd, #a78bfa)";
  const spin = mood === "speaking" ? "2.2s" : mood === "listening" ? "4s" : "9s";
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }} aria-hidden>
      <span className="absolute -inset-[30%] rounded-full opacity-60 blur-md"
        style={{ background: colors, animation: `lena-spin ${spin} linear infinite` }} />
      <span className="absolute inset-0 overflow-hidden rounded-full"
        style={{ animation: mood === "speaking" ? "lena-breathe 0.9s ease-in-out infinite" : "lena-breathe 3.5s ease-in-out infinite" }}>
        <span className="absolute -inset-1/4" style={{ background: colors, animation: `lena-spin ${spin} linear infinite` }} />
        <span className="absolute inset-0 rounded-full"
          style={{ background: "radial-gradient(circle at 32% 28%, rgba(255,255,255,.85), rgba(255,255,255,.15) 32%, transparent 55%), radial-gradient(circle at 70% 80%, rgba(76,29,149,.14), transparent 60%)" }} />
      </span>
      <style>{"@keyframes lena-spin{to{transform:rotate(360deg)}}@keyframes lena-breathe{0%,100%{transform:scale(.94)}50%{transform:scale(1.04)}}@keyframes lena-bar{0%,100%{transform:scaleY(.3)}50%{transform:scaleY(1)}}"}</style>
    </span>
  );
}
