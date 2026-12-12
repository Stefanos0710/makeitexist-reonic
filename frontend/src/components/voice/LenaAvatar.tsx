/** Lena's face (illustrated avatar) with a live ring: green while listening, blue voice bars while speaking. */
const AVATAR = new URL("./lena-avatar.webp", import.meta.url).href;

type Mood = "speaking" | "listening" | "idle";

export function LenaAvatar({ size = 44, mood = "idle" }: { size?: number; mood?: Mood }) {
  const ring = mood === "listening" ? "ring-emerald-400" : mood === "speaking" ? "ring-link" : "ring-blue-line";
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} aria-hidden>
      {mood !== "idle" && <span className={`absolute inset-0 rounded-full ${mood === "listening" ? "bg-emerald-400/35" : "bg-link/30"} animate-ping`} />}
      <img src={AVATAR} alt="" width={size} height={size} draggable={false}
        className={`relative rounded-full object-cover ring-2 ring-offset-2 ring-offset-paper ${ring}`} style={{ width: size, height: size }} />
      {mood === "speaking" && (
        <span className="absolute -right-1 -bottom-1 flex h-4 items-end gap-[2px] rounded-full bg-link px-1 py-0.5 shadow">
          {[0, 150, 300].map((delay) => (
            <span key={delay} className="w-[3px] animate-[lena-bar_0.9s_ease-in-out_infinite] rounded-full bg-white"
              style={{ animationDelay: `${delay}ms`, height: "100%" }} />
          ))}
        </span>
      )}
      <style>{"@keyframes lena-bar{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}"}</style>
    </span>
  );
}
