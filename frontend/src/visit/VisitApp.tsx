/**
 * Site visit flow (storyboard docs/demo_walkthrough_deck.html), built only from the design-system primitives:
 * Home checklist (SectionCard + ChecklistRow) -> CameraFab -> CaptureScreen -> ToastDock (batch_delta)
 * -> ReviewSheet (retake / OCR review / outdated-cabinet callout / conflict) -> Finish gate.
 * Electrical beats 4 + 5 (frames 32-48) are the reference; other agents' items render through the same rows.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowsClockwise,
  Camera,
  Check,
  CheckCircle,
  CheckSquare,
  FlagCheckered,
  ImageSquare,
  Lightning,
  ListChecks,
  NotePencil,
  Sun,
  TextT,
  Thermometer,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  Button,
  CalloutBanner,
  ChecklistRow,
  ReviewSheet,
  SectionCard,
  ToastDock,
  type ToastItem,
} from "../design-system";
import {
  api,
  conflictChoices,
  isHuman,
  photoUrl,
  toReviewStatus,
  uniqueByTitle,
  valueText,
  type BatchDelta,
  type Evidence,
  type Flag,
  type Item,
  type ProjectState,
} from "./api";
import { CaptureScreen } from "./CaptureScreen";

type Toast = ToastItem & { delta?: BatchDelta; finish?: ProjectState["finish_readiness"] };

/** "Electrical" tab: items the electrical agent + photo sorter fill (owner: Donghyun) */
const ELECTRICAL_TITLES = new Set([
  "Meter cabinet replacement", "Meter change needed?", "Meters need merging?", "Meter number", "Meter cabinet number",
  "Meter location", "Photos of the meter cabinet", "Photo of meter 1.8.0 (readable meter number and reading)",
  "Photo of meter 2.8.0 (readable meter number and reading)", "Photo of the service connection box",
  "Photo quality check", "How is hot water supplied?", "Photos of the current heating system",
  "Location of the new heat pump's indoor unit", "Heat pump location outdoors", "Wall penetration, inside",
  "Wall penetration, outside",
]);

const TOAST_KIND: Record<BatchDelta["toast_kind"], ToastItem["kind"]> = {
  review: "ready",
  retake: "warning",
  alert: "conflict",
  conflict: "conflict",
  guide_360: "angle_360",
};

function itemIcon(it: Item) {
  if (it.type === "Image") return <ImageSquare size={18} weight="bold" />;
  if (it.type === "Checkbox") return <CheckSquare size={18} weight="bold" />;
  if (it.type === "Freetext") return <TextT size={18} weight="bold" />;
  return <ListChecks size={18} weight="bold" />;
}

function sectionIcon(block: string, segment: string) {
  if (/meter|electric|grid|connection/i.test(segment) || /grid/i.test(block)) return <Lightning size={24} weight="bold" />;
  if (/heat/i.test(block)) return <Thermometer size={24} weight="bold" />;
  return <Sun size={24} weight="bold" />;
}

function evidenceSummary(it: Item): string | undefined {
  const parts: string[] = [];
  if (it.note) parts.push(it.note);
  const quotes = it.evidence
    .filter((e) => e.quote && e.type !== "rule")
    .map((e) => `${e.file ? e.file.replace(/^img_(\w{6}).*$/, "$1") + ": " : ""}${e.quote}`);
  if (quotes.length) parts.push(quotes.slice(0, 3).join(" · "));
  return parts.join(" — ") || undefined;
}

// ---------------------------------------------------------------- photo with evidence boxes
const PhotoWithBoxes: React.FC<{ file: string; evidence: Evidence[]; tone?: "red" | "gold" | "green"; caption?: string }> = ({
  file,
  evidence,
  tone = "red",
  caption,
}) => {
  const color = { red: "#DC2626", gold: "#D4920E", green: "#16A34A" }[tone];
  const boxes = evidence.filter((e) => e.file === file && e.box);
  const seen = new Set<string>();
  return (
    <figure className="overflow-hidden rounded-2xl border-2 border-[#C7D4F5] bg-white">
      <div className="relative">
        <img src={photoUrl(file)} className="block w-full" />
        {boxes
          .filter((e) => {
            const k = `${e.region}${e.box}`;
            return seen.has(k) ? false : (seen.add(k), true);
          })
          .map((e, i) => {
            const [x0, y0, x1, y1] = e.box!;
            return (
              <div
                key={i}
                className="pointer-events-none absolute rounded-md border-[3px]"
                style={{ left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%`, borderColor: color }}
              >
                {e.region && (
                  <span className="absolute -top-[3px] -left-[3px] rounded-br-md px-1.5 py-0.5 text-[10px] font-extrabold text-white" style={{ background: color }}>
                    {e.region.replace(/_/g, " ")}
                  </span>
                )}
              </div>
            );
          })}
      </div>
      {caption && <figcaption className="px-3 py-2 text-xs font-semibold text-[#586A9C]">{caption}</figcaption>}
    </figure>
  );
};

// ---------------------------------------------------------------- one checklist row wired to the API
const ItemRow: React.FC<{ it: Item; onReview: (body: Record<string, unknown>) => void }> = ({ it, onReview }) => {
  const status = toReviewStatus(it);
  const choices = conflictChoices(it);
  const asValue = (v: string) => (it.type === "Checkbox" ? v.split(", ").filter(Boolean) : v);
  return (
    <ChecklistRow
      icon={itemIcon(it)}
      label={it.title}
      value={valueText(it)}
      status={status}
      confidence={status === "ai_preliminary" || status === "needs_review" ? it.confidence || undefined : undefined}
      evidenceSummary={evidenceSummary(it)}
      editableValue={it.type === "Freetext"}
      conflictChoices={
        status === "conflict" && choices.length >= 2
          ? [
              { sourceLabel: choices[0].source, sourceType: choices[0].source === "voice" ? "transcript" : "photo", value: choices[0].value },
              { sourceLabel: choices[1].source, sourceType: choices[1].source === "voice" ? "transcript" : "photo", value: choices[1].value },
            ]
          : undefined
      }
      onConfirm={it.value != null && it.value !== "" ? () => onReview({ action: "confirm", item_id: it.id }) : undefined}
      onChangeValue={(v) => onReview({ action: "override", item_id: it.id, value: asValue(v) })}
      onResolveConflict={(v) => onReview({ action: "override", item_id: it.id, value: asValue(v) })}
    />
  );
};

// ---------------------------------------------------------------- the app
export const VisitApp: React.FC = () => {
  const [project, setProject] = useState<ProjectState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [openToast, setOpenToast] = useState<string | null>(null);
  const [capture, setCapture] = useState<{ open: boolean; retakeOf?: string }>({ open: false });
  const [error, setError] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<Set<string>>(new Set());
  const [noteAdded, setNoteAdded] = useState<Set<string>>(new Set());
  const [onlyMine, setOnlyMine] = useState(location.hash.includes("electrical"));

  const mode = new URLSearchParams(location.search).get("mode") as "offline" | "live" | null;

  const start = useCallback(() => {
    setToasts([]);
    setBlocking(new Set());
    setNoteAdded(new Set());
    api.create("Family Weber", mode ?? undefined).then(setProject).catch((e) => setError(String(e.message ?? e)));
  }, [mode]);
  useEffect(start, [start]);

  const byId = useMemo(() => Object.fromEntries((project?.checklist.items ?? []).map((i) => [i.id, i])), [project]);
  const flagsByKey = useMemo(() => Object.fromEntries((project?.checklist.flags ?? []).map((f) => [f.key, f])), [project]);

  const review = async (body: Record<string, unknown>) => {
    if (!project) return;
    try {
      setProject(await api.review(project.id, body));
    } catch (e) {
      setError(String((e as Error).message));
    }
  };

  const shoot = async (shot: { files?: File[]; demo?: string[] }) => {
    if (!project) return;
    const replaces = capture.retakeOf;
    setCapture({ open: false });
    const tmp = `analyzing-${Date.now()}`;
    setToasts((t) => [
      { id: tmp, kind: "analyzing", title: replaces ? "Analyzing retake…" : "Analyzing image…", subtitle: "Checking clarity & reading the photo" },
      ...t.filter((x) => !(replaces && x.delta?.rejected_photos.some((r) => r.file === replaces))),
    ]);
    try {
      const res = await api.ingest(project.id, { ...shot, replaces });
      setProject(res);
      const d = res.batch_delta;
      const nothingNew = !d.affected_item_ids.length && !d.new_flags.length && !d.rejected_photos.length && !d.new_conflicts.length;
      setToasts((t) => [
        // AGENTS.md: a toast is only an open review task, never a plain "photo added"
        ...(nothingNew ? [] : [{ id: d.batch_id, kind: TOAST_KIND[d.toast_kind], title: d.toast_title, subtitle: d.toast_subtitle, delta: d }]),
        ...t.filter((x) => x.id !== tmp),
      ]);
    } catch (e) {
      setToasts((t) => t.filter((x) => x.id !== tmp));
      setError(String((e as Error).message));
    }
  };

  const dropToast = (id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id));
    setOpenToast(null);
  };

  const finish = async () => {
    if (!project) return;
    const r = await api.finish(project.id);
    setProject({ ...project, finished: r.finished, finish_readiness: r });
    if (r.finished) {
      setBlocking(new Set());
      return;
    }
    setBlocking(new Set(r.blocking_sections.flatMap((b) => b.item_ids.map((i) => byId[i]?.segment ?? ""))));
    setToasts((t) => [
      { id: `finish-${Date.now()}`, kind: "warning", title: `Finish blocked · ${r.blocking_sections.length} sections`, subtitle: "Tap to see what is missing", finish: r },
      ...t.filter((x) => !x.finish),
    ]);
  };

  // group items: block -> segment
  const sections = useMemo(() => {
    const out: { block: string; segment: string; items: Item[] }[] = [];
    for (const it of project?.checklist.items ?? []) {
      if (onlyMine && !ELECTRICAL_TITLES.has(it.title)) continue;
      let s = out.find((x) => x.block === it.block && x.segment === it.segment);
      if (!s) out.push((s = { block: it.block, segment: it.segment, items: [] }));
      s.items.push(it);
    }
    return out;
  }, [project, onlyMine]);

  const counts = useMemo(() => {
    const items = (project?.checklist.items ?? []).filter((i) => !onlyMine || ELECTRICAL_TITLES.has(i.title));
    return {
      green: items.filter((i) => i.status === "filled" && isHuman(i)).length,
      yellow: items.filter((i) => i.status === "filled" && !isHuman(i)).length,
      human: items.filter((i) => i.status === "needs_human").length,
      conflict: items.filter((i) => i.status === "conflict").length,
      total: items.length,
    };
  }, [project, onlyMine]);

  const active = toasts[0] ?? null;
  const opened = toasts.find((t) => t.id === openToast) ?? null;

  if (!project) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#F2F5FC] p-6 text-center font-semibold text-[#071B71]">
        {error ? (
          <div>
            <p className="text-lg font-extrabold">Can't reach the backend</p>
            <p className="mt-1 text-sm text-[#586A9C]">{error}</p>
            <p className="mt-3 text-xs text-[#586A9C]">Start it with: uvicorn copilot.api.app:app --port 8000</p>
          </div>
        ) : (
          "Creating project…"
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F5FC] pb-40">
      {/* sticky navy header */}
      <header className="sticky top-0 z-30 border-b-2 border-[#04104A] bg-[#071B71] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold tracking-wider text-[#FFC043] uppercase">
              Site visit · {project.metadata.mode === "live" ? "Live AI" : "Offline labels"}
            </p>
            <h1 className="flex items-center gap-2 truncate text-lg font-extrabold tracking-tight">
              {project.metadata.name}
              {project.finished && <CheckCircle size={22} weight="bold" className="text-[#4ADE80]" />}
            </h1>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="onNavyOutline" leftIcon={<ArrowsClockwise size={16} weight="bold" />} onClick={start}>
              New
            </Button>
            <Button size="sm" variant="success" leftIcon={<FlagCheckered size={16} weight="bold" />} onClick={finish}>
              Finish
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-3 px-4 py-4">
        {error && (
          <div className="flex items-center justify-between rounded-2xl border-2 border-[#F8B4B4] bg-[#FEE8E8] px-3 py-2 text-sm font-bold text-[#A31818]">
            {error}
            <button className="cursor-pointer text-xs underline" onClick={() => setError(null)}>
              dismiss
            </button>
          </div>
        )}

        <SectionCard surface="navy" eyebrow="Progress" title={`${counts.green + counts.yellow} of ${counts.total} filled`}
          subtitle={`${counts.green} confirmed · ${counts.yellow} AI estimate · ${counts.human} need you · ${counts.conflict} conflicts`}
          icon={<NotePencil size={24} weight="bold" />}>
          <p className="text-xs font-semibold text-[#B7C6F5]">
            Tap the gold camera to add a photo. Everything the AI fills lands in the stack at the bottom; nothing blocks you.
          </p>
        </SectionCard>

        <div className="flex rounded-2xl border-2 border-[#C7D4F5] bg-white p-1">
          {[
            [false, "All sections"],
            [true, "Electrical (my part)"],
          ].map(([mine, label]) => (
            <button
              key={String(label)}
              onClick={() => setOnlyMine(mine as boolean)}
              className={`flex-1 cursor-pointer rounded-xl px-3 py-2 text-sm font-extrabold ${
                onlyMine === mine ? "bg-[#071B71] text-white" : "text-[#586A9C]"
              }`}
            >
              {label as string}
            </button>
          ))}
        </div>

        {sections.map((s) => {
          const done = s.items.filter((i) => i.status === "filled").length;
          const active = s.items.some((i) => i.status !== "missing");
          return (
            <SectionCard
              key={s.block + s.segment + String(onlyMine)}
              eyebrow={s.block}
              title={s.segment.replace(/^(PV|HP): /, "")}
              icon={sectionIcon(s.block, s.segment)}
              iconTone={active ? "gold" : "softBlue"}
              progressText={`${done}/${s.items.length}`}
              attentionBadge={blocking.has(s.segment)}
              collapsible
              defaultOpen={onlyMine}
            >
              <div className="space-y-2">
                {uniqueByTitleInSection(s.items).map((it) => (
                  <ItemRow key={it.id} it={it} onReview={review} />
                ))}
              </div>
            </SectionCard>
          );
        })}
      </main>

      <ToastDock
        activeToast={active}
        queuedCount={Math.max(0, toasts.length - 1)}
        onExpandToast={(t) => t.kind !== "analyzing" && setOpenToast(t.id)}
        onCameraClick={() => setCapture({ open: true })}
      />

      {opened && (
        <BatchSheet
          toast={opened}
          project={project}
          byId={byId}
          flagsByKey={flagsByKey}
          noteAdded={noteAdded}
          onNoteAdded={(k) => setNoteAdded((s) => new Set(s).add(k))}
          onReview={review}
          onMinimize={() => setOpenToast(null)}
          onDone={() => dropToast(opened.id)}
          onCamera={(retakeOf) => {
            setOpenToast(null);
            setCapture({ open: true, retakeOf });
          }}
        />
      )}

      <CaptureScreen open={capture.open} retakeOf={capture.retakeOf} onClose={() => setCapture({ open: false })} onShot={shoot} />
    </div>
  );
};

function uniqueByTitleInSection(items: Item[]) {
  return uniqueByTitle(items);
}

// ---------------------------------------------------------------- review sheet per toast
interface SheetProps {
  toast: Toast;
  project: ProjectState;
  byId: Record<string, Item>;
  flagsByKey: Record<string, Flag>;
  noteAdded: Set<string>;
  onNoteAdded: (key: string) => void;
  onReview: (body: Record<string, unknown>) => Promise<void> | void;
  onMinimize: () => void;
  onDone: () => void;
  onCamera: (retakeOf?: string) => void;
}

const BatchSheet: React.FC<SheetProps> = (p) => {
  const { toast, project, byId, flagsByKey } = p;

  // Finish gate
  if (toast.finish) {
    return (
      <ReviewSheet open eyebrow="Finish gate" title="Not ready to finish" subtitle="These sections still need you" onCompactToToast={p.onMinimize}
        onQuickCamera={() => p.onCamera()} footer={<Button fullWidth variant="outline" onClick={p.onDone}>Close</Button>}>
        {toast.finish.blocking_sections.map((b) => (
          <div key={b.segment} className="rounded-2xl border-2 border-[#F8B4B4] bg-white p-3">
            <p className="flex items-center gap-2 text-sm font-extrabold text-[#A31818]">
              <WarningCircle size={18} weight="bold" /> {b.segment}
            </p>
            <ul className="mt-1 list-disc pl-5 text-xs font-semibold text-[#586A9C]">
              {[...new Set(b.reasons)].map((r) => <li key={r}>{r}</li>)}
            </ul>
          </div>
        ))}
      </ReviewSheet>
    );
  }

  const d = toast.delta!;
  const affected = uniqueByTitle(d.affected_item_ids.map((i) => byId[i]).filter(Boolean));

  // Beat 4: blurry / glare -> retake
  if (d.toast_kind === "retake") {
    const rej = d.rejected_photos[0];
    const flag = flagsByKey[rej.flag_key] ?? d.new_flags.find((f) => f.key === rej.flag_key);
    return (
      <ReviewSheet open eyebrow="Photo quality gate" title="Too blurry to read" subtitle="Nothing was guessed from this photo"
        onCompactToToast={p.onMinimize} onQuickCamera={() => p.onCamera()}
        footer={
          <div className="flex gap-2">
            <Button fullWidth variant="gold" size="lg" leftIcon={<Camera size={20} weight="bold" />} onClick={() => p.onCamera(rej.file)}>
              Retake photo
            </Button>
            <Button variant="outline" size="lg" onClick={p.onMinimize}>Later</Button>
          </div>
        }>
        <PhotoWithBoxes file={rej.file} evidence={flag?.evidence ?? []} tone="gold"
          caption={rej.quality_issues.length ? `Detected: ${rej.quality_issues.join(", ")}` : undefined} />
        <CalloutBanner tone="gold" title={rej.reason} summary="Retake it before you leave the basement." details={flag?.explanation ?? undefined} />
        {affected.filter((i) => i.status !== "filled").map((it) => <ItemRow key={it.id} it={it} onReview={p.onReview} />)}
      </ReviewSheet>
    );
  }

  // Beat 5: outdated cabinet (any high flag with a callout)
  const alert = d.new_flags.find((f) => f.level === "high" && f.code !== "retake_photo");
  if (d.toast_kind === "alert" && alert) {
    const f = flagsByKey[alert.key] ?? alert;
    const files = [...new Set(f.evidence.filter((e) => e.file).map((e) => e.file!))];
    const flagged = uniqueByTitle(f.item_ids.map((i) => byId[i]).filter(Boolean));
    const others = affected.filter((i) => !flagged.some((x) => x.title === i.title));
    const noteItem = f.append_note ? byId[f.append_note.item_id] : undefined;
    const confirmAll = async () => {
      await p.onReview({ action: "acknowledge_flag", flag_key: f.key });
      for (const it of [...flagged, ...others])
        if (it.status === "filled" && !isHuman(it)) await p.onReview({ action: "confirm", item_id: it.id });
      p.onDone();
    };
    return (
      <ReviewSheet open eyebrow={f.code === "outdated_cabinet" ? "Electrical · critical" : "Critical finding"}
        title={f.code === "outdated_cabinet" ? "Meter cabinet check" : "Check before planning"}
        subtitle={`${flagged.length + others.length} items from ${d.photos.length > 1 ? `${d.photos.length} photos` : "this photo"}`}
        onCompactToToast={p.onMinimize} onQuickCamera={() => p.onCamera()}
        footer={
          <div className="flex gap-2">
            <Button fullWidth variant="success" size="lg" leftIcon={<Check size={20} weight="bold" />} onClick={confirmAll}>
              Confirm & close
            </Button>
            <Button variant="outline" size="lg" onClick={p.onMinimize}>Later</Button>
          </div>
        }>
        <CalloutBanner
          tone="danger"
          title={f.text}
          summary={f.item_titles.length ? `Affects: ${[...new Set(f.item_titles)].join(", ")}` : "Tap ? for the reasons"}
          details={f.explanation ?? undefined}
          actionLabel={f.append_note ? "+ Add to further notes" : undefined}
          actionDoneLabel="Added to notes"
          onAction={async () => {
            if (!f.append_note) return;
            await p.onReview({ action: "append_note", note_item_id: f.append_note.item_id, note_text: f.append_note.text });
            p.onNoteAdded(f.key);
          }}
        />
        {p.noteAdded.has(f.key) && noteItem && (
          <div className="rounded-2xl border-2 border-[#9EE2B8] bg-[#E7F9EE] p-3 text-xs font-semibold text-[#117A37]">
            <p className="font-extrabold uppercase tracking-wide">{noteItem.title}</p>
            <p className="mt-1 whitespace-pre-line text-[#0B4F24]">{valueText(noteItem)}</p>
          </div>
        )}
        {files.map((file) => <PhotoWithBoxes key={file} file={file} evidence={f.evidence} tone="red" />)}
        {[...flagged, ...others].map((it) => <ItemRow key={it.id} it={it} onReview={p.onReview} />)}
      </ReviewSheet>
    );
  }

  // Beat 4b / generic batch review (incl. conflicts): affected rows, editable text, photos with boxes
  const labels = Object.fromEntries(project.photo_labels.map((l) => [l.file, l]));
  const meterShot = d.photos.some((f) => labels[f]?.category === "meter_reading");
  const extra = meterShot
    ? uniqueByTitle(project.checklist.items.filter((i) => i.title === "Meter number" && !affected.some((a) => a.title === i.title)))
    : [];
  const rows = [...extra, ...affected, ...d.new_conflicts.map((i) => byId[i]).filter(Boolean)];
  const evidence = rows.flatMap((i) => i.evidence);
  const reading = rows.flatMap((i) => i.evidence).find((e) => e.file && d.photos.includes(e.file) && /\d{3,}[.,]\d/.test(e.quote ?? ""));
  const confirmAll = async () => {
    for (const it of uniqueByTitle(rows)) if (it.status === "filled" && !isHuman(it)) await p.onReview({ action: "confirm", item_id: it.id });
    p.onDone();
  };
  return (
    <ReviewSheet open eyebrow={d.toast_kind === "conflict" ? "Conflict" : d.photos.length > 1 ? `From ${d.photos.length} photos` : "From this photo"} title={d.toast_title}
      subtitle={d.toast_kind === "conflict" ? "Transcript and photo disagree: pick the right one" : "Check the AI answers (yellow). Edit anything that is wrong."}
      onCompactToToast={p.onMinimize} onQuickCamera={() => p.onCamera()}
      footer={
        <div className="flex gap-2">
          <Button fullWidth variant="success" size="lg" leftIcon={<Check size={20} weight="bold" />} onClick={confirmAll}>Confirm all</Button>
          <Button variant="outline" size="lg" className="whitespace-nowrap" onClick={p.onDone} title="Keep the AI answers (stay yellow)">Keep AI</Button>
        </div>
      }>
      {reading && (
        <div className="flex items-center justify-between rounded-xl bg-[#0B1640] px-3 py-2 font-mono text-sm text-[#86EFAC]">
          <span>READ FROM PHOTO</span>
          <span className="font-extrabold">{reading.quote}</span>
        </div>
      )}
      {d.photos.map((file) => <PhotoWithBoxes key={file} file={file} evidence={evidence} tone="green" caption={labels[file]?.description} />)}
      {uniqueByTitle(rows).map((it) => <ItemRow key={it.id} it={it} onReview={p.onReview} />)}
      {!rows.length && <p className="text-sm font-semibold text-[#586A9C]">Nothing new from {d.photos.length > 1 ? "these photos" : "this photo"}.</p>}
    </ReviewSheet>
  );
};

export default VisitApp;
