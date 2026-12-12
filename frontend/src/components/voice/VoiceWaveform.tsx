const bars = [26, 34, 24, 48, 28, 62, 86, 62, 42, 30, 24, 46, 34, 76, 96, 65, 36, 24, 28, 32, 54, 35, 40, 74, 84, 55, 30, 24, 41, 58, 38, 29];

export function VoiceWaveform({ recording = false }: { recording?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`voice-wave mt-2 flex h-9 items-center justify-between gap-[clamp(2px,0.65vw,5px)] ${recording ? "text-wave-red" : "text-wave"}`}
    >
      {bars.map((height, index) => (
        <span
          key={index}
          className="h-full min-w-0 max-w-1.5 flex-1 rounded-full bg-current"
          style={{ height: `${height}%`, animationDelay: `${(index % 7) * -110}ms` }}
        />
      ))}
    </div>
  );
}
