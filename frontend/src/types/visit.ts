import type { ConflictChoice, FieldInputKind, ReviewStatus, ToastKind } from "../design-system";

export type SectionId =
  | "building"
  | "site_geo"
  | "roof"
  | "electrical"
  | "voice_heating";

export interface ChecklistItemData {
  id: string;
  sectionId: SectionId;
  label: string;
  value?: string;
  placeholder?: string;
  inputKind?: FieldInputKind;
  status: ReviewStatus;
  confidence?: number;
  evidenceSummary?: string;
  editableValue?: boolean;
  required?: boolean;
  options?: string[];
  conflictChoices?: [ConflictChoice, ConflictChoice];
}

export interface CalloutFlag {
  id: string;
  sectionId: SectionId;
  tone: "danger" | "gold" | "navy";
  title: string;
  summary?: string;
  tags?: string[];
  details: string;
  actionLabel?: string;
  noteTargetSection?: SectionId;
  noteText?: string;
  noteAdded?: boolean;
}

export interface ToastJob {
  id: string;
  kind: ToastKind;
  title: string;
  subtitle: string;
  eyebrow: string;
  affectedItemIds: string[];
  callout?: CalloutFlag;
  isBlurryRetake?: boolean;
  is360Prompt?: boolean;
  anglesCaptured?: number;
}

export interface ProjectVisit {
  id: string;
  customerName: string;
  address: string;
  phone: string;
  buildingType?: string;
  finished: boolean;
  updatedAt: string;
  items: ChecklistItemData[];
  flags: CalloutFlag[];
  electricalNotes: string[];
  exteriorAngles: number;
}

export type CameraScenarioId =
  | "roof_closeup"
  | "exterior_360"
  | "meter_blurry"
  | "meter_ocr"
  | "electrical_outdated"
  | "hot_water_photo";
