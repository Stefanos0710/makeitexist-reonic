import React, { useState } from "react";
import {
  Plus,
  House,
  MapPin,
  ArrowRight,
  CheckCircle,
  Sparkle,
  FolderOpen,
  UserPlus,
} from "@phosphor-icons/react";
import { Button, IconBadge, SectionCard, StatusBadge } from "../design-system";
import type { ProjectVisit } from "../types/visit";

interface ProjectsScreenProps {
  visits: ProjectVisit[];
  onCreateCustomer: (name: string) => void;
  onSelectVisit: (visitId: string) => void;
}

export const ProjectsScreen: React.FC<ProjectsScreenProps> = ({
  visits,
  onCreateCustomer,
  onSelectVisit,
}) => {
  const [creating, setCreating] = useState(false);
  const [customerName, setCustomerName] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) return;
    onCreateCustomer(customerName.trim());
    setCustomerName("");
    setCreating(false);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:px-6">
      {/* Reonic Navy Hero */}
      <SectionCard
        surface="navy"
        eyebrow="Field Sales Workspace"
        title="Site Visit Copilot"
        subtitle="Snap photos, pin the address, or drop transcripts — AI autofills the Reonic checklist in the background while you stay in flow."
        icon={<Sparkle size={24} weight="bold" />}
        progressText={`${visits.length} ${visits.length === 1 ? "project" : "projects"}`}
      >
        {!creating ? (
          <Button
            variant="gold"
            size="lg"
            fullWidth
            leftIcon={<Plus size={22} weight="bold" />}
            onClick={() => setCreating(true)}
          >
            Create New Customer
          </Button>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <label className="block text-xs font-extrabold tracking-wider text-[#FFC043] uppercase">
              Customer / Family Name
            </label>
            <input
              autoFocus
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Family Schneider"
              className="h-13 w-full rounded-2xl border-2 border-[#314BC2] bg-[#13288A] px-4 text-base font-extrabold text-white placeholder-[#8FA4E8] outline-none focus:border-[#FFC043]"
            />
            <div className="flex gap-2.5">
              <Button
                type="button"
                variant="onNavyOutline"
                size="md"
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="gold"
                size="md"
                fullWidth
                leftIcon={<UserPlus size={20} weight="bold" />}
                disabled={!customerName.trim()}
              >
                Create Empty Checklist
              </Button>
            </div>
          </form>
        )}
      </SectionCard>

      {/* Active & Recent Customer Visits */}
      <SectionCard
        eyebrow="Your Visits"
        title="Customer Checklists"
        subtitle="Tap a project to open its checklist, capture photos, or export to engineering."
        icon={<FolderOpen size={24} weight="bold" />}
        iconTone="navy"
      >
        <div className="space-y-3">
          {visits.map((visit) => {
            const filledCount = visit.items.filter((i) => i.status !== "missing").length;
            const totalCount = visit.items.length;
            const pct = Math.round((filledCount / totalCount) * 100);

            return (
              <button
                key={visit.id}
                type="button"
                onClick={() => onSelectVisit(visit.id)}
                className="reonic-tactile flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 border-[#C7D4F5] border-b-[4px] bg-white p-3.5 text-left hover:bg-[#F7F9FF] active:border-b-2"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <IconBadge tone={visit.finished ? "confirmed" : "softBlue"} size="md">
                    {visit.finished ? (
                      <CheckCircle size={24} weight="bold" />
                    ) : (
                      <House size={24} weight="bold" />
                    )}
                  </IconBadge>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-base font-extrabold text-[#071B71]">
                        {visit.customerName}
                      </span>
                      {visit.finished ? (
                        <StatusBadge status="human_confirmed" compact label="Finished" />
                      ) : filledCount > 0 ? (
                        <StatusBadge
                          status="ai_preliminary"
                          compact
                          label={`${filledCount}/${totalCount} filled`}
                        />
                      ) : (
                        <StatusBadge status="missing" compact label="Empty" />
                      )}
                    </div>
                    <p className="mt-1 flex items-center gap-1 truncate text-xs font-semibold text-[#586A9C]">
                      <MapPin size={14} weight="bold" />
                      <span>{visit.address || "No address pinned yet"}</span>
                    </p>
                    <div className="mt-2 h-2 w-40 overflow-hidden rounded-full bg-[#E6ECFF]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          visit.finished ? "bg-[#16A34A]" : "bg-[#13288A]"
                        }`}
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                </div>

                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-[#C7D4F5] bg-[#F2F5FC] text-[#071B71]">
                  <ArrowRight size={18} weight="bold" />
                </span>
              </button>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
};
