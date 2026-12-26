export type CycleKind = "menstrual" | "ovulation";
export type PeriodFlow = "spotting" | "light" | "normal" | "heavy";
export type CervicalMucus = "dry" | "sticky" | "creamy" | "watery" | "stretchy";
export type BleedingType = "period" | "spotting" | "other" | "unsure";
export type PeriodPosition = "start" | "ongoing" | "end" | "unknown";
export const dischargeObservations = ["sticky discharge", "creamy discharge", "watery discharge", "stretchy discharge"] as const;
export const bleedingAmounts = [1, 2, 3, 4] as const;
export type BleedingAmount = (typeof bleedingAmounts)[number];
export type DischargeObservation = "discharge" | (typeof dischargeObservations)[number];
export const otherObservationKinds = ["spotting", "unknown bleeding", "discharge", "unsure", ...dischargeObservations] as const;
export type OtherObservation = (typeof otherObservationKinds)[number];
export type AnchorDecision = "confirmed" | "uncertain" | "related";
export type CycleObservation =
  | {
      kind: "menstrual";
      flow?: PeriodFlow;
      bleedingType?: BleedingType;
      periodPosition?: PeriodPosition;
      unexpected?: boolean;
      periodStart?: string;
      periodEnd?: boolean;
      anchorDecision?: AnchorDecision;
    }
  | { kind: "ovulation"; mucus?: CervicalMucus; anchorDecision?: AnchorDecision }
  | { kind: "other"; detail?: OtherObservation; bleeding?: BleedingAmount; discharge?: DischargeObservation };

export function otherSymptoms(observation?: CycleObservation): {
  bleeding?: BleedingAmount;
  discharge?: DischargeObservation;
} {
  if (observation?.kind !== "other") return {};
  const { detail, bleeding, discharge } = observation;
  return {
    bleeding: bleeding ?? (detail === "spotting" ? 1 : detail === "unknown bleeding" ? 2 : undefined),
    discharge: discharge ?? (detail === "discharge" || dischargeObservations.some((type) => type === detail)
      ? detail as DischargeObservation : undefined),
  };
}
export type JournalEntry = { mood: string; symptoms: string; notes: string };
export type DiaryTextRun = { start: number; end: number } & Partial<DiaryFormatting>;
export type DiaryPageMetadata = { dated?: boolean; displayDate?: string; contentsStyle?: DiaryFormatting; titleFonts?: DiaryTextRun[]; entryFonts?: DiaryTextRun[] };
export type DiaryPage = { entry: string; title: string; style?: DiaryFormatting } & DiaryPageMetadata;
export type DiaryFormatting = {
  font: "theme" | "CormorantGaramond" | "SpaceMono" | "system" | "Kalam" | "DancingScript" | "Allura" | "PatrickHand";
  ink: "text" | "rose" | "olive" | "pink" | "plum" | "violet";
  highlight: "none" | "rose" | "sage" | "purple" | "blue";
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  size?: number;
};
export type DiaryStyle = DiaryFormatting & DiaryPageMetadata & {
  title?: string;
  pages?: Record<string, DiaryPage>;
  bookPages?: Record<string, { number: number; modifiedAt?: string }>;
};
export type ReflectionEntry = {
  pattern: string;
  action: string;
  completed: string[];
};
export type CycleData = {
  version: 1;
  days: Record<string, CycleKind>;
  journal: Record<string, JournalEntry>;
  observations?: Record<string, CycleObservation>;
  pendingDays?: Record<string, true>;
  diaryStyles?: Record<string, DiaryStyle>;
  diary?: Record<string, string>;
  reflections?: Record<string, ReflectionEntry>;
};
export const emptyCycleData = (): CycleData => ({
  version: 1,
  days: {},
  journal: {},
});

// Local date keys avoid UTC shifting an entry to the preceding/following day.
export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function parseDate(key: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new Error("Invalid date");
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  if (dateKey(date) !== key) throw new Error("Invalid date");
  return date;
}
export function addDays(key: string, amount: number): string {
  const date = parseDate(key);
  date.setDate(date.getDate() + amount);
  return dateKey(date);
}
export function daysBetween(start: string, end: string): number {
  const utc = (key: string) => {
    const date = parseDate(key);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  return Math.round((utc(end) - utc(start)) / 86400000);
}
export function rangeDates(start: string, end: string): string[] {
  const length = daysBetween(start, end);
  if (length < 0)
    throw new Error("Choose an end date on or after the start date.");
  if (length > 365) throw new Error("Choose a range of one year or less.");
  return Array.from({ length: length + 1 }, (_, index) =>
    addDays(start, index),
  );
}
export type DateRange = { start: string | null; end: string | null };
export function selectRange(range: DateRange, day: string): DateRange {
  parseDate(day);
  if (!range.start || range.end) return { start: day, end: null };
  // Like a booking picker, an earlier click starts a new range.
  return day < range.start
    ? { start: day, end: null }
    : { start: range.start, end: day };
}
export function applyRange(
  data: CycleData,
  kind: CycleKind | null,
  start: string,
  end: string,
  observation?: CycleObservation,
): CycleData {
  if (observation && (observation.kind === "other" ? kind !== null : observation.kind !== kind))
    throw new Error("Observation does not match marking");
  const observations = { ...data.observations };
  const days = { ...data.days };
  for (const day of rangeDates(start, end)) {
    if (kind) days[day] = kind;
    else delete days[day];
    if (!kind || data.days[day] !== kind) delete observations[day];
    if (observation) observations[day] = observation;
  }
  return {
    ...data,
    days,
    ...(data.observations || observation ? { observations } : {}),
  };
}
export function reportedPeriodStarts(data: CycleData, today: string): string[] {
  return Object.keys(data.days)
    .filter((day) => {
      const observation = data.observations?.[day];
      return (
        day <= today &&
        !data.pendingDays?.[day] &&
        data.days[day] === "menstrual" &&
        observation?.kind === "menstrual" &&
        observation.periodPosition === "start" &&
        !observation.unexpected &&
        ["period", "spotting"].includes(observation.bleedingType ?? "period")
      );
    })
    .sort();
}
export function cycleDay(data: CycleData, today: string): number | null {
  const starts = reportedPeriodStarts(data, today);
  return starts.length
    ? daysBetween(starts[starts.length - 1], today) + 1
    : null;
}
export function readCycleData(value: string): CycleData {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object")
    throw new Error("Invalid saved data");
  const data = parsed as CycleData;
  if (
    data.version !== 1 ||
    !data.days ||
    !data.journal ||
    typeof data.days !== "object" ||
    typeof data.journal !== "object" ||
    Array.isArray(data.days) ||
    Array.isArray(data.journal)
  )
    throw new Error("Invalid saved data");
  for (const [day, kind] of Object.entries(data.days)) {
    parseDate(day);
    if (kind !== "menstrual" && kind !== "ovulation")
      throw new Error("Invalid saved marking");
  }
  for (const [day, entry] of Object.entries(data.journal)) {
    parseDate(day);
    if (
      !entry ||
      !["mood", "symptoms", "notes"].every(
        (field) => typeof entry[field as keyof JournalEntry] === "string",
      )
    )
      throw new Error("Invalid saved journal");
  }
  if (data.observations) {
    if (
      typeof data.observations !== "object" ||
      Array.isArray(data.observations)
    )
      throw new Error("Invalid observations");
    for (const [day, observation] of Object.entries(data.observations)) {
      parseDate(day);
      if (!observation || (observation.kind === "other" ? !!data.days[day] : observation.kind !== data.days[day]))
        throw new Error("Invalid observation marking");
      if (observation.kind !== "other" && observation.anchorDecision !== undefined && !["confirmed", "uncertain", "related"].includes(observation.anchorDecision)) throw new Error("Invalid anchor decision");
      if (observation.kind === "menstrual") {
        if (
          observation.bleedingType &&
          !["period", "spotting", "other", "unsure"].includes(
            observation.bleedingType,
          )
        )
          throw new Error("Invalid bleeding type");
        if (
          observation.periodPosition &&
          !["start", "ongoing", "end", "unknown"].includes(
            observation.periodPosition,
          )
        )
          throw new Error("Invalid period position");
        if (observation.periodStart) parseDate(observation.periodStart);
        if (observation.periodEnd != null && typeof observation.periodEnd !== "boolean") throw new Error("Invalid period end");
        if (
          observation.unexpected != null &&
          typeof observation.unexpected !== "boolean"
        )
          throw new Error("Invalid bleeding flag");
        if (
          Object.keys(observation).some(
            (key) =>
              ![
                "kind",
                "flow",
                "bleedingType",
                "periodPosition",
                "unexpected",
                "periodStart",
                "periodEnd",
                "anchorDecision",
              ].includes(key),
          ) ||
          (observation.flow !== undefined &&
            !["spotting", "light", "normal", "heavy"].includes(
              observation.flow,
            ))
        )
          throw new Error("Invalid flow");
      } else if (observation.kind === "ovulation") {
        if (
          Object.keys(observation).some(
            (key) => !["kind", "mucus", "anchorDecision"].includes(key),
          ) ||
          (observation.mucus !== undefined &&
            !["dry", "sticky", "creamy", "watery", "stretchy"].includes(
              observation.mucus,
            ))
        )
          throw new Error("Invalid mucus");
      } else if (
        observation.kind !== "other" ||
        (!observation.detail && !observation.bleeding && !observation.discharge) ||
        (observation.detail !== undefined && !otherObservationKinds.includes(observation.detail)) ||
        (observation.bleeding !== undefined && !bleedingAmounts.includes(observation.bleeding)) ||
        (observation.discharge !== undefined && observation.discharge !== "discharge" &&
          !dischargeObservations.some((type) => type === observation.discharge))
      ) throw new Error("Invalid observation");
    }
  }
  if (data.reflections) {
    if (typeof data.reflections !== "object" || Array.isArray(data.reflections))
      throw new Error("Invalid saved reflection");
    for (const [day, entry] of Object.entries(data.reflections)) {
      parseDate(day);
      if (
        !entry ||
        typeof entry.pattern !== "string" ||
        typeof entry.action !== "string" ||
        !Array.isArray(entry.completed) ||
        !entry.completed.every((id) => typeof id === "string")
      )
        throw new Error("Invalid saved reflection");
    }
  }
  if (data.pendingDays) {
    if (typeof data.pendingDays !== "object" || Array.isArray(data.pendingDays))
      throw new Error("Invalid pending dates");
    for (const [day, value] of Object.entries(data.pendingDays)) {
      parseDate(day);
      if (value !== true || !data.days[day])
        throw new Error("Invalid pending date");
    }
  } else {
    const today = dateKey(new Date());
    const pending: Record<string, true> = {};
    for (const day of Object.keys(data.days))
      if (day > today) pending[day] = true;
    if (Object.keys(pending).length) data.pendingDays = pending;
  }
  if (data.diaryStyles) {
    if (typeof data.diaryStyles !== "object" || Array.isArray(data.diaryStyles))
      throw new Error("Invalid diary styles");
    for (const [day, style] of Object.entries(data.diaryStyles)) {
      parseDate(day);
      if (
        !style ||
        !["theme", "CormorantGaramond", "SpaceMono", "system", "Kalam", "DancingScript"].includes(
          style.font,
        ) ||
        !["text", "rose", "olive", "pink", "plum", "violet"].includes(style.ink) ||
        !["none", "rose", "sage"].includes(style.highlight)
      )
        throw new Error("Invalid diary style");
    }
  }
  if (data.diary) {
    if (typeof data.diary !== "object" || Array.isArray(data.diary))
      throw new Error("Invalid diary");
    for (const [day, entry] of Object.entries(data.diary)) {
      parseDate(day);
      if (typeof entry !== "string") throw new Error("Invalid diary entry");
    }
  }
  return data;
}

// Future markings remain plans until a user explicitly logs them on/after that date.
export function applyLoggedRange(
  data: CycleData,
  kind: CycleKind | null,
  start: string,
  end: string,
  today: string,
  observation?: CycleObservation,
): CycleData {
  const next = applyRange(data, kind, start, end, observation);
  const pendingDays = { ...data.pendingDays };
  for (const day of rangeDates(start, end)) {
    if (kind && day > today) pendingDays[day] = true;
    else delete pendingDays[day];
  }
  return { ...next, pendingDays };
}
export const ovulationMarkerTint = 0.1;

export function mixColor(
  color: string,
  surface: string,
  amount = 0.48,
): string {
  const rgb = (value: string): number[] => {
    if (value.startsWith("#")) {
      const hex = value.slice(1);
      return [0, 2, 4].map((index) =>
        parseInt(hex.slice(index, index + 2), 16),
      );
    }
    return (
      value
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number) ?? [255, 255, 255]
    );
  };
  const base = rgb(color),
    paper = rgb(surface);
  return `rgb(${base.map((value, index) => Math.round(value * (1 - amount) + paper[index] * amount)).join(", ")})`;
}

export type EstimatedPhase = "follicular" | "luteal";
