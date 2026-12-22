export const journalLimits = { lastPage: 1000, pageLength: 3000, titleLength: 80, extraJsonLength: 12000 };

const defaultFormatting = { font: "theme", ink: "text", highlight: "none" };

export const hasJournal = (diary, style) =>
  !!(diary || style?.title || style?.dated || Object.keys(style?.bookPages ?? {}).length ||
    (style && Object.keys(defaultFormatting).some(key => style[key] !== defaultFormatting[key])) ||
    Object.values(style?.pages ?? {}).some(page => page?.title || page?.entry || page?.style || page?.dated));

export function validBookPages(pages) {
  if (pages === undefined) return true;
  if (!pages || typeof pages !== "object" || Array.isArray(pages)) return false;
  return Object.entries(pages).every(([slot, page]) =>
    /^[1-9]\d{0,3}$/.test(slot) && Number(slot) <= journalLimits.lastPage &&
    page && typeof page === "object" && !Array.isArray(page) &&
    Object.keys(page).every(key => key === "number" || key === "modifiedAt") &&
    Number.isSafeInteger(page.number) && page.number > 0 &&
    (page.modifiedAt === undefined || (typeof page.modifiedAt === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(page.modifiedAt) &&
      Number.isFinite(Date.parse(page.modifiedAt)))));
}

function firstPage(style) {
  if (!style) return undefined;
  const first = { ...style };
  delete first.pages;
  delete first.bookPages;
  return first;
}

// Older clients can send a base without the server-assigned book metadata.
export function comparableJournalDocument(value) {
  if (!value?.diaryStyle) return value;
  const style = { ...value.diaryStyle };
  delete style.bookPages;
  if (Object.keys(style).every(key => style[key] === defaultFormatting[key] && key in defaultFormatting)) {
    const document = { ...value };
    delete document.diaryStyle;
    return document;
  }
  return { ...value, diaryStyle: style };
}

export function mergeDiaryStyle(base, local, remote, equal) {
  const localFirst = firstPage(local), remoteFirst = firstPage(remote);
  const baseFirst = firstPage(base);
  let conflict = false;
  const merge = (before, left, right) => {
    if (equal(left, before)) return right;
    if (!equal(right, before) && !equal(left, right)) conflict = true;
    return left;
  };
  const first = merge(baseFirst, localFirst, remoteFirst);
  const pages = Object.fromEntries(
    [...new Set([...Object.keys(base?.pages ?? {}), ...Object.keys(local?.pages ?? {}), ...Object.keys(remote?.pages ?? {})])]
      .map(slot => [slot, merge(base?.pages?.[slot], local?.pages?.[slot], remote?.pages?.[slot])])
      .filter(([, page]) => page !== undefined),
  );
  if (!first && !Object.keys(pages).length && !remote?.bookPages) return { conflict };
  return {
    conflict,
    style: {
      ...(first ?? defaultFormatting),
      ...(Object.keys(pages).length ? { pages } : {}),
      ...(remote?.bookPages ? { bookPages: remote.bookPages } : {}),
    },
  };
}

export function journalSlots(document) {
  const style = document?.diaryStyle;
  const first = firstPage(style);
  return [
    ...(hasJournal(document?.diary, first) ? [1] : []),
    ...Object.keys(style?.pages ?? {}).filter(slot =>
      /^[1-9]\d{0,3}$/.test(slot) && Number(slot) >= 2 && Number(slot) <= journalLimits.lastPage).map(Number),
  ];
}

function pageContent(document, slot) {
  if (slot > 1) return document?.diaryStyle?.pages?.[slot];
  return { ...(firstPage(document?.diaryStyle) ?? defaultFormatting), entry: document?.diary ?? "" };
}

// Only the canonical stored numbers are trusted. Keep the identity after an edit
// empties a page so the same date and slot still refer to that page.
export function numberJournalPages(value, previous, allocate, equal, modifiedAt) {
  if (!value) return value;
  const { bookPages: submitted, ...style } = value.diaryStyle ?? {};
  const bookPages = { ...previous?.diaryStyle?.bookPages };
  for (const slot of new Set([...Object.keys(bookPages).map(Number), ...journalSlots(value)])) {
    const identity = bookPages[slot];
    if (!identity) bookPages[slot] = { number: allocate(slot) };
    else if (modifiedAt && !equal(pageContent(value, slot), pageContent(previous, slot))) {
      bookPages[slot] = { ...identity, modifiedAt };
    }
  }
  if (Object.keys(bookPages).length) {
    return { ...value, diaryStyle: { ...defaultFormatting, ...style, bookPages } };
  }
  return submitted ? { ...value, diaryStyle: style } : value;
}
