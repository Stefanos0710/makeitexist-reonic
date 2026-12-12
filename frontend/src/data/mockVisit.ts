import type { ChecklistItemData, ProjectVisit } from "../types/visit";

export const SAMPLE_ADDRESSES = [
  "Sonnenstraße 14, 80331 München",
  "Lindenweg 8, 85748 Garching",
  "Bergblick 22, 82319 Starnberg",
];

export function createEmptyItems(): ChecklistItemData[] {
  return [
    // 01 · Building & Customer
    {
      id: "building_type",
      sectionId: "building",
      label: "Building Type",
      inputKind: "select",
      status: "missing",
      required: true,
      options: ["Single family", "Multi family", "Commercial"],
    },
    {
      id: "ownership",
      sectionId: "building",
      label: "Property Ownership",
      inputKind: "select",
      options: ["Owner-occupied", "Rented", "Landlord"],
      status: "missing",
      editableValue: true,
    },

    // 02 · Site & Solar (Google Maps)
    {
      id: "roof_area",
      sectionId: "site_geo",
      label: "Estimated Roof Area",
      inputKind: "text",
      placeholder: "e.g. 118 m²",
      status: "missing",
      required: true,
      editableValue: true,
    },
    {
      id: "roof_orientation",
      sectionId: "site_geo",
      label: "Roof Orientation & Pitch",
      inputKind: "text",
      placeholder: "e.g. South-West · 34°",
      status: "missing",
      editableValue: true,
    },
    {
      id: "solar_irradiation",
      sectionId: "site_geo",
      label: "Solar Yield Potential",
      inputKind: "text",
      placeholder: "Auto-filled via Maps",
      status: "missing",
      editableValue: true,
    },
    {
      id: "regional_subsidies",
      sectionId: "site_geo",
      label: "Eligible Regional Subsidies",
      inputKind: "text",
      placeholder: "Auto-filled via Postal Code",
      status: "missing",
      editableValue: true,
    },

    // 03 · Roof & 3D Geometry
    {
      id: "roof_tile_type",
      sectionId: "roof",
      label: "Roof Tile Type",
      inputKind: "select",
      status: "missing",
      required: true,
      editableValue: true,
      options: [
        "Beaver tail",
        "Flat tile",
        "Pantile",
        "Frankfurt pan tile",
        "Other",
      ],
    },
    {
      id: "roof_mossiness",
      sectionId: "roof",
      label: "Mossiness Level",
      inputKind: "select",
      status: "missing",
      editableValue: true,
      options: ["Clean", "Light moss", "Heavy moss"],
    },
    {
      id: "roof_condition",
      sectionId: "roof",
      label: "Roof Condition",
      inputKind: "select",
      status: "missing",
      required: true,
      editableValue: true,
      options: ["Excellent", "Good", "Mediocre", "Poor"],
    },

    // 04 · Electrical & Meter Cabinet
    {
      id: "meter_id",
      sectionId: "electrical",
      label: "Electricity Meter ID (OCR)",
      inputKind: "text",
      placeholder: "e.g. 1EMH00 9482 1104",
      status: "missing",
      required: true,
      editableValue: true,
    },
    {
      id: "cabinet_compatibility",
      sectionId: "electrical",
      label: "PV / Battery Compatibility",
      inputKind: "select",
      options: [
        "Compatible — Ready for PV",
        "Minor upgrade (SLS / ÜSS)",
        "Incompatible — Cabinet replacement needed",
      ],
      status: "missing",
      required: true,
      editableValue: true,
    },
    {
      id: "main_fuse",
      sectionId: "electrical",
      label: "Main Fuse / SLS Breaker",
      inputKind: "select",
      options: ["3× 35A SLS (Modern)", "3× 50A SLS (Modern)", "3× 35A NH00 (Legacy)", "Porcelain fuses"],
      status: "missing",
      editableValue: true,
    },

    // 05 · Heating, Hot Water & Wishes (Voice)
    {
      id: "hot_water_system",
      sectionId: "voice_heating",
      label: "Hot Water System",
      inputKind: "select",
      options: ["300L Storage Tank", "Small flow heater", "Heat pump boiler", "Gas combi"],
      status: "missing",
      required: true,
      editableValue: true,
    },
    {
      id: "project_timeline",
      sectionId: "voice_heating",
      label: "Target Installation Timeline",
      inputKind: "date",
      placeholder: "Pick date or quarter…",
      options: ["ASAP", "Q2 2026", "Q3 2026", "Q4 2026", "2027+"],
      status: "missing",
      editableValue: true,
    },
  ];
}

export function createEmptyVisit(customerName: string, address = ""): ProjectVisit {
  return {
    id: `visit-${Date.now()}`,
    customerName: customerName.trim() || "New Customer",
    address,
    phone: "+49 170 482 9910",
    finished: false,
    updatedAt: "Just now",
    items: createEmptyItems(),
    flags: [],
    electricalNotes: [],
    exteriorAngles: 0,
  };
}

export function createDemoVisit(): ProjectVisit {
  const base = createEmptyVisit("Family Weber", "Sonnenstraße 14, 80331 München");
  base.id = "visit-weber-demo";
  base.buildingType = "Single family";
  base.updatedAt = "2 min ago";
  base.exteriorAngles = 1;

  const patch: Record<string, Partial<ChecklistItemData>> = {
    building_type: {
      value: "Single family",
      status: "human_confirmed",
    },
    ownership: {
      value: "Owner-occupied",
      status: "ai_preliminary",
      confidence: 0.91,
      evidenceSummary: "Extracted from intro voice note: 'We bought the house in 2018.'",
    },
    roof_area: {
      value: "118 m² (two south-west planes)",
      status: "ai_preliminary",
      confidence: 0.89,
      evidenceSummary: "Google Maps Solar API footprint + ridge segmentation for Sonnenstraße 14.",
    },
    roof_orientation: {
      value: "South-West (215°) · 34° pitch",
      status: "human_confirmed",
      confidence: 0.94,
      evidenceSummary: "Confirmed against satellite compass azimuth.",
    },
    solar_irradiation: {
      value: "1,140 kWh / m² / yr",
      status: "ai_preliminary",
      confidence: 0.96,
      evidenceSummary: "PVGIS & Munich solar cadastre baseline.",
    },
    regional_subsidies: {
      value: "KfW 270 + Munich PV Bonus (€300/kWp)",
      status: "ai_preliminary",
      confidence: 0.84,
      evidenceSummary: "Matched postal code 80331 (City of Munich Förderprogramm Klimaneutrale Gebäude).",
    },
    roof_tile_type: {
      value: "Frankfurt pan tile",
      status: "ai_preliminary",
      confidence: 0.93,
      evidenceSummary: "Detected flat trough + symmetrical rounded concrete ridge in roof_closeup_01.jpg.",
    },
    roof_mossiness: {
      value: "Light moss",
      status: "ai_preliminary",
      confidence: 0.87,
      evidenceSummary: "Flat moss patches along overlap seams; no structural lichen overgrowth.",
    },
    roof_condition: {
      value: "Good",
      status: "ai_preliminary",
      confidence: 0.88,
      evidenceSummary: "Mature terracotta patina, zero missing or cracked tiles detected.",
    },
  };

  base.items = base.items.map((item) =>
    patch[item.id] ? { ...item, ...patch[item.id] } : item
  );
  return base;
}
