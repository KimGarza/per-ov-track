import { diaryFonts, validJournalMarks } from "./journal-marks.mjs";
import { validBookPages } from "./journal-pages.mjs";
import { journalLimits } from "./sync-rules.mjs";
import { isCalendarDate as date } from "./reset-range.mjs";

const object = v => v !== null && typeof v === "object" && !Array.isArray(v);

function validDiaryFormatting(style) {
  return object(style) &&
    diaryFonts.includes(style.font) &&
    ["text", "rose", "olive", "pink", "plum", "violet"].includes(style.ink) &&
    ["none", "rose", "sage", "purple", "blue"].includes(style.highlight);
}
const diaryMetadataKeys = ["dated", "displayDate", "contentsStyle", "titleFonts", "entryFonts"];
function validDiaryMetadata(page, title, entry) {
  return (page.dated === undefined || page.dated === true) &&
    (page.displayDate === undefined || (page.dated === true && date(page.displayDate))) &&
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
        /^[1-9]\d{0,3}$/.test(number) && Number(number) >= 2 && Number(number) <= journalLimits.lastPage &&
        object(page) && Object.keys(page).every(key => ["title", "entry", "style", ...diaryMetadataKeys].includes(key)) &&
        (page.style === undefined || (validDiaryFormatting(page.style) && Object.keys(page.style).length === 3)) &&
        validDiaryMetadata(page, page.title, page.entry) &&
        typeof page.title === "string" && page.title.length <= journalLimits.titleLength &&
        typeof page.entry === "string" && page.entry.length <= journalLimits.pageLength
      )
    ));
}
const reportDate = d => date(d) && d <= new Date(Date.now() + 86400000).toISOString().slice(0, 10);
function validPregnancyTest(t) {
  return object(t) && Object.keys(t).every(key => ["id", "day", "result", "type"].includes(key)) &&
    (t.id == null || typeof t.id === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(t.id)) && reportDate(t.day) && ["positive", "negative", "unclear"].includes(t.result) &&
    (t.type === undefined || ["analog", "digital", "blood", "doctor", "other"].includes(t.type));
}
function validTrackingPause(p) {
  return object(p) && Object.keys(p).every(k => ["from", "through", "status", "reportKey", "confirmedOn", "conception", "dueDate", "lastPeriod", "birthDate", "outcomeRecordedOn", "tests", "returnEstimate", "returnEstimateDay", "outcomeDateKnown", "waitForAnchor", "frozenThrough", "frozenSettings"].includes(k)) &&
    reportDate(p.from) && (p.reportKey == null || reportDate(p.reportKey)) && ["pending", "pregnant", "ended", "postpartum", "resolved"].includes(p.status) &&
    (p.through == null || (reportDate(p.through) && p.through >= p.from)) &&
    (["ended", "resolved"].includes(p.status) ? !!p.through : !p.through) &&
    ["conception", "dueDate", "lastPeriod", "birthDate", "frozenThrough"].every(k => p[k] == null || date(p[k])) &&
    (p.confirmedOn == null || (reportDate(p.confirmedOn) && p.confirmedOn >= p.from && (!p.through || p.confirmedOn <= p.through))) &&
    ["conception", "lastPeriod", "birthDate", "outcomeRecordedOn"].every(k => p[k] == null || reportDate(p[k])) &&
    (p.conception == null || p.dueDate == null || p.conception <= p.dueDate) &&
    (p.lastPeriod == null || p.conception == null || p.lastPeriod <= p.conception) &&
    (p.returnEstimateDay == null || (p.status === "ended" && p.returnEstimate === true && date(p.returnEstimateDay) && p.returnEstimateDay > p.through)) &&
    ["returnEstimate", "outcomeDateKnown", "waitForAnchor"].every(k => p[k] == null || typeof p[k] === "boolean") &&
    (p.tests == null || (Array.isArray(p.tests) && p.tests.length <= 100 && p.tests.every(t => validPregnancyTest(t)))) &&
    (p.frozenSettings == null || (object(p.frozenSettings) && Object.keys(p.frozenSettings).every(k => ["cycleLength", "periodLength", "ovulationDay"].includes(k)) &&
      Number.isInteger(p.frozenSettings.cycleLength) && p.frozenSettings.cycleLength >= 15 && p.frozenSettings.cycleLength <= 90 &&
      Number.isInteger(p.frozenSettings.periodLength) && p.frozenSettings.periodLength >= 1 && p.frozenSettings.periodLength < p.frozenSettings.cycleLength &&
      (p.frozenSettings.ovulationDay == null || (Number.isInteger(p.frozenSettings.ovulationDay) && p.frozenSettings.ovulationDay > p.frozenSettings.periodLength && p.frozenSettings.ovulationDay <= p.frozenSettings.cycleLength))));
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
          "periodEnd",
          "unexpected",
          "mucus",
          "anchorDecision",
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
      (["bleedingType", "periodPosition", "periodStart", "periodEnd", "unexpected"].every(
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
      (v.periodEnd == null || typeof v.periodEnd === "boolean") &&
      (v.unexpected == null || typeof v.unexpected === "boolean") &&
      (v.periodPosition !== "start" ||
        (v.kind === "menstrual" &&
          [undefined, null, "period", "spotting"].includes(v.bleedingType))) &&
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
      (v.anchorDecision == null || (["menstrual", "ovulation"].includes(v.kind) && ["confirmed", "uncertain", "related"].includes(v.anchorDecision))) &&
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
          "predictionExclusions",
          "predictionRefresh",
          "trackingPauses",
          "pregnancyTests",
          "pregnancyReports",
          "alwaysShowPregnancy", "showPregnancyTracker",
          "showPregnancyWeeks",
        ].includes(k),
      ) &&
      (v.predictionExclusions == null || (Array.isArray(v.predictionExclusions) && v.predictionExclusions.length <= 500 && v.predictionExclusions.every(x => object(x) && Object.keys(x).every(k => ["from", "through", "kind"].includes(k)) && date(x.from) && date(x.through) && x.from <= x.through && (x.kind == null || ["menstrual", "ovulation"].includes(x.kind))))) &&
      (v.predictionRefresh == null || (typeof v.predictionRefresh === "string" && /^[a-f0-9]{1,16}$/.test(v.predictionRefresh))) &&
      (v.pregnancyTests == null || (Array.isArray(v.pregnancyTests) && v.pregnancyTests.length <= 100 && v.pregnancyTests.every(t => validPregnancyTest(t)))) &&
      ["alwaysShowPregnancy", "showPregnancyTracker", "showPregnancyWeeks"].every(k => v[k] == null || typeof v[k] === "boolean") &&
      (v.pregnancyReports == null || (object(v.pregnancyReports) && Object.entries(v.pregnancyReports).every(([day, r]) =>
        reportDate(day) && object(r) && Object.keys(r).every(k => ["reason", "decision", "tests", "lateDays", "expectedPeriod", "expectedPeriodsByDay", "lastMenstrualStartsByDay", "statusEvents", "statusBreaks", "resolved", "outcome", "calendarClears", "calendarArchived"].includes(k)) &&
        ["late", "test", "notPregnant"].includes(r.reason) && ["keep", "pause", "pregnant", "notYet", "unsure"].includes(r.decision) &&
        (r.tests == null || (Array.isArray(r.tests) && r.tests.length <= 100 && r.tests.every(t => validPregnancyTest(t)))) &&
        (r.reason !== "test" || (r.tests?.length > 0 || Array.isArray(r.tests))) &&
        (r.lateDays == null || (Array.isArray(r.lateDays) && r.lateDays.length <= 100 && r.lateDays.every(reportDate))) &&
        (r.expectedPeriod == null || reportDate(r.expectedPeriod)) &&
        (r.expectedPeriodsByDay == null || (object(r.expectedPeriodsByDay) &&
          Object.entries(r.expectedPeriodsByDay).every(([day, expected]) =>
            r.lateDays?.includes(day) && reportDate(expected) && expected <= day))) &&
        (r.lastMenstrualStartsByDay == null || (object(r.lastMenstrualStartsByDay) &&
          Object.entries(r.lastMenstrualStartsByDay).every(([reported, start]) => {
            const expected = r.expectedPeriodsByDay?.[reported] ?? r.expectedPeriod;
            return r.lateDays?.includes(reported) && reportDate(expected) && expected <= reported &&
              object(start) && Object.keys(start).every(k => k === "day" || k === "estimated") &&
              reportDate(start.day) && start.day < expected && (start.estimated == null || typeof start.estimated === "boolean");
          }))) &&
        (r.statusEvents == null || (Array.isArray(r.statusEvents) && r.statusEvents.length <= 100 &&
          r.statusEvents.every(event => object(event) && Object.keys(event).every(k => ["id", "day", "status", "details"].includes(k)) &&
            (event.id == null || typeof event.id === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(event.id)) && reportDate(event.day) && ["pregnant", "unsure", "notPregnant", "ended", "birth"].includes(event.status) &&
            (event.details == null || (event.status === "pregnant" && object(event.details) &&
              Object.keys(event.details).every(k => ["lastPeriod", "conception", "dueDate"].includes(k) && date(event.details[k])) &&
              (!event.details.lastPeriod || !event.details.conception || event.details.lastPeriod <= event.details.conception) &&
              (!event.details.dueDate || (!event.details.lastPeriod || event.details.lastPeriod <= event.details.dueDate) &&
                (!event.details.conception || event.details.conception <= event.details.dueDate))))))) &&
        (r.statusBreaks == null || (Array.isArray(r.statusBreaks) && r.statusBreaks.length <= 100 && r.statusBreaks.every(reportDate))) &&
        (r.calendarArchived == null || typeof r.calendarArchived === "boolean" && (!r.calendarArchived || r.resolved === true)) &&
        (r.calendarClears == null || (Array.isArray(r.calendarClears) && r.calendarClears.length <= 500 &&
          r.calendarClears.every(range => object(range) && Object.keys(range).length === 2 &&
            date(range.from) && date(range.through) && range.from <= range.through))) &&
        (r.resolved == null || typeof r.resolved === "boolean") &&
        (r.outcome == null || ["ended", "birth", "cycleResumed", "archived"].includes(r.outcome))
      ))) &&
      (v.trackingPauses == null || (Array.isArray(v.trackingPauses) && v.trackingPauses.length <= 100 && v.trackingPauses.every(validTrackingPause) &&
        v.trackingPauses.every((p, i, a) => i === 0 || (a[i-1].through && a[i-1].through < p.from)))) &&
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
