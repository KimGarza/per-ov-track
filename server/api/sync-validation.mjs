import { diaryFonts, validJournalMarks } from "./journal-marks.mjs";
import { validBookPages } from "./journal-pages.mjs";
import { journalLimits } from "./sync-rules.mjs";
import { isCalendarDate as date } from "./reset-range.mjs";

const object = v => v !== null && typeof v === "object" && !Array.isArray(v);

function validDiaryFormatting(style) {
  return object(style) &&
    diaryFonts.includes(style.font) &&
    ["text", "rose", "olive", "pink", "plum", "violet"].includes(style.ink) &&
    ["none", "rose", "sage"].includes(style.highlight);
}
const diaryMetadataKeys = ["dated", "contentsStyle", "titleFonts", "entryFonts"];
function validDiaryMetadata(page, title, entry) {
  return (page.dated === undefined || page.dated === true) &&
    (page.contentsStyle === undefined || (validDiaryFormatting(page.contentsStyle) && Object.keys(page.contentsStyle).length === 3)) &&
    validJournalMarks(page.titleFonts, typeof title === "string" ? title.length : 0) &&
    validJournalMarks(page.entryFonts, typeof entry === "string" ? entry.length : 0);
}
function validDiaryStyle(style, diary) {
  return validDiaryFormatting(style) &&
    Object.keys(style).every(key => ["font", "ink", "highlight", "title", "pages", "bookPages", ...diaryMetadataKeys].includes(key)) &&
    validBookPages(style.bookPages) &&
    validDiaryMetadata(style, style.title, diary) &&
    (style.title === undefined || (typeof style.title === "string" && style.title.length <= journalLimits.titleLength)) &&
    (style.pages === undefined || (
      object(style.pages) &&
      JSON.stringify(style.pages).length <= journalLimits.extraJsonLength &&
      Object.entries(style.pages).every(([number, page]) =>
        /^[1-9]\d?$/.test(number) && Number(number) >= 2 && Number(number) <= journalLimits.lastPage &&
        object(page) && Object.keys(page).every(key => ["title", "entry", "style", ...diaryMetadataKeys].includes(key)) &&
        (page.style === undefined || (validDiaryFormatting(page.style) && Object.keys(page.style).length === 3)) &&
        validDiaryMetadata(page, page.title, page.entry) &&
        typeof page.title === "string" && page.title.length <= journalLimits.titleLength &&
        typeof page.entry === "string" && page.entry.length <= journalLimits.pageLength
      )
    ));
}
export function validateDocument(key, v) {
  if (v === null) return key.startsWith("day:");
  if (!object(v) || JSON.stringify(v).length > 60000) return false;
  if (key.startsWith("day:")) {
    const d = key.slice(4);
    const latest = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    return (
      date(d) &&
      d <= latest &&
      Object.keys(v).every((k) =>
        [
          "date",
          "kind",
          "confirmed",
          "flow",
          "bleedingType",
          "otherObservation",
          "otherBleeding",
          "otherDischarge",
          "periodPosition",
          "periodStart",
          "unexpected",
          "mucus",
          "mood",
          "symptoms",
          "notes",
          "diary",
          "diaryStyle",
          "reflection",
          "deleted",
        ].includes(k),
      ) &&
      (v.date == null || v.date === d) &&
      (v.otherObservation == null || (v.kind == null && ["spotting", "unknown bleeding", "discharge", "unsure", "sticky discharge", "creamy discharge", "watery discharge", "stretchy discharge"].includes(v.otherObservation))) &&
      (v.otherBleeding == null || (v.kind == null && [1, 2, 3, 4].includes(v.otherBleeding))) &&
      (v.otherDischarge == null || (v.kind == null && ["discharge", "sticky discharge", "creamy discharge", "watery discharge", "stretchy discharge"].includes(v.otherDischarge))) &&
      (v.flow == null || v.kind === "menstrual") &&
      (v.mucus == null || v.kind === "ovulation") &&
      (["bleedingType", "periodPosition", "periodStart", "unexpected"].every(
        (k) => v[k] == null,
      ) ||
        v.kind === "menstrual") &&
      [undefined, null, "period", "spotting", "other", "unsure"].includes(
        v.bleedingType,
      ) &&
      [undefined, null, "start", "ongoing", "end", "unknown"].includes(
        v.periodPosition,
      ) &&
      (v.periodStart == null || (date(v.periodStart) && v.periodStart <= d)) &&
      (v.unexpected == null || typeof v.unexpected === "boolean") &&
      (v.periodPosition !== "start" ||
        (v.kind === "menstrual" &&
          [undefined, null, "period"].includes(v.bleedingType) &&
          v.flow !== "spotting")) &&
      [undefined, null, "menstrual", "ovulation"].includes(v.kind) &&
      [undefined, null, "spotting", "light", "normal", "heavy"].includes(
        v.flow,
      ) &&
      [
        undefined,
        null,
        "dry",
        "sticky",
        "creamy",
        "watery",
        "stretchy",
      ].includes(v.mucus) &&
      (v.confirmed == null || typeof v.confirmed === "boolean") &&
      (v.diaryStyle == null || validDiaryStyle(v.diaryStyle, v.diary)) &&
      (v.reflection == null ||
        (object(v.reflection) &&
          Object.keys(v.reflection).every((k) =>
            ["pattern", "action", "completed"].includes(k),
          ) &&
          typeof v.reflection.pattern === "string" &&
          v.reflection.pattern.length <= 2000 &&
          typeof v.reflection.action === "string" &&
          v.reflection.action.length <= 2000 &&
          Array.isArray(v.reflection.completed) &&
          v.reflection.completed.length <= 20 &&
          v.reflection.completed.every(
            (k) => typeof k === "string" && k.length <= 100,
          ))) &&
      ["mood", "symptoms", "notes", "diary"].every(
        (k) =>
          v[k] == null ||
          (typeof v[k] === "string" &&
            v[k].length <= (k === "diary" ? 20000 : k === "mood" ? 200 : 5000)),
      )
    );
  }
  if (key === "theme")
    return (
      Object.keys(v).length === 1 &&
      ["grace", "petal", "burgundy", "sanctuary"].includes(v.name)
    );
  if (key === "avatar")
    return (
      Object.keys(v).length === 1 &&
      ["flower", "dove", "heart", "cross", "sun", "leaf"].includes(v.id)
    );
  if (key === "settings")
    return (
      Object.keys(v).every((k) =>
        [
          "completed",
          "lastPeriodStart",
          "lastOvulation",
          "pregnancyIntent",
          "cycleLength",
          "periodLength",
          "ovulationDay",
          "predictionStart",
          "useCustomLengths",
          "predictionsEnabled",
          "profileVersion",
          "questionnaireStatus",
          "questionnaireStep",
          "noticeDismissed",
          "regularity",
          "typicalFlow",
          "cycleLengthKnown",
          "periodLengthKnown",
          "contraception",
          "contraceptiveMethod",
          "pregnant",
          "postpartum",
          "breastfeeding",
          "trackingGoal",
          "lastPeriodApproximate",
        ].includes(k),
      ) &&
      Number.isInteger(v.cycleLength) &&
      v.cycleLength >= 15 &&
      v.cycleLength <= 90 &&
      Number.isInteger(v.periodLength) &&
      v.periodLength >= 1 &&
      v.periodLength <= 20 &&
      v.periodLength < v.cycleLength &&
      ["lastPeriodStart", "lastOvulation", "predictionStart"].every(
        (k) => v[k] == null || date(v[k]),
      ) &&
      [
        undefined,
        null,
        "trying",
        "struggling",
        "no",
        "pregnant",
        "unsure",
      ].includes(v.pregnancyIntent) &&
      [undefined, null, 2].includes(v.profileVersion) &&
      [undefined, null, "partial", "skipped", "completed"].includes(
        v.questionnaireStatus,
      ) &&
      (v.questionnaireStep == null ||
        (Number.isInteger(v.questionnaireStep) &&
          v.questionnaireStep >= 0 &&
          v.questionnaireStep <= 3)) &&
      [undefined, null, "regular", "variable", "unknown"].includes(
        v.regularity,
      ) &&
      [
        undefined,
        null,
        "light",
        "normal",
        "heavy",
        "varies",
        "unknown",
      ].includes(v.typicalFlow) &&
      [
        undefined,
        null,
        "none",
        "hormonal",
        "nonhormonal",
        "stopped",
        "unknown",
      ].includes(v.contraception) &&
      [undefined, null, "understand", "symptoms", "conceive", "other"].includes(
        v.trackingGoal,
      ) &&
      (v.contraceptiveMethod == null ||
        (typeof v.contraceptiveMethod === "string" &&
          v.contraceptiveMethod.length <= 100)) &&
      [
        "completed",
        "useCustomLengths",
        "predictionsEnabled",
        "noticeDismissed",
        "cycleLengthKnown",
        "periodLengthKnown",
        "pregnant",
        "postpartum",
        "breastfeeding",
        "lastPeriodApproximate",
      ].every((k) => v[k] == null || typeof v[k] === "boolean") &&
      (v.ovulationDay == null ||
        (Number.isInteger(v.ovulationDay) &&
          v.ovulationDay > v.periodLength &&
          v.ovulationDay <= v.cycleLength))
    );
  return false;
}
// Coupled settings and delete-vs-edit are indivisible; other independent fields merge.
