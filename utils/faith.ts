import catalog from '@/data/verses.json';
import topicData from '@/data/guidance.json';
import { addDays, dateKey, parseDate } from './cycle';

export type Verse = { id: string; reference: string; text: string; translation: string };
export type GuidanceCard = { verse: Verse; explanation: string; goal: string };
export type ChristianDay = { name: string; verseId: string; icon: string };
export const verses: Record<string, Verse> = catalog;
export const guidanceTopics = topicData;
export function topicCards(id: string): GuidanceCard[] {
  const topic = guidanceTopics.find(item => item.id === id) ?? guidanceTopics[0];
  return topic.cards.map(card => ({ verse: verses[card.verseId], explanation: card.explanation, goal: card.goal }));
}
// Gregorian Easter and observances timed relative to Easter Sunday.
function easterDate(year: number) {
  const golden = year % 19;
  const century = Math.floor(year / 100);
  const withinCentury = year % 100;
  const leapCenturies = Math.floor(century / 4);
  const correction = Math.floor((century + 8) / 25);
  const lunarCorrection = Math.floor((century - correction + 1) / 3);
  const moon = (19 * golden + century - leapCenturies - lunarCorrection + 15) % 30;
  const weekday = (32 + 2 * (century % 4) + 2 * Math.floor(withinCentury / 4) - moon - withinCentury % 4) % 7;
  const exception = Math.floor((golden + 11 * moon + 22 * weekday) / 451);
  const date = moon + weekday - 7 * exception + 114;
  return dateKey(new Date(year, Math.floor(date / 31) - 1, date % 31 + 1, 12));
}
export function christianDays(year: number): Record<string, ChristianDay> {
  const easter = easterDate(year);
  return {
    [dateKey(new Date(year, 11, 25, 12))]: { name: 'Christmas · The birth of Jesus', verseId: 'luke-2-11', icon: '☆' },
    [addDays(easter, -7)]: { name: 'Palm Sunday', verseId: 'john-12-13', icon: '❧' },
    [addDays(easter, -3)]: { name: 'The Last Supper', verseId: 'john-13-34', icon: '♧' },
    [addDays(easter, -2)]: { name: 'Good Friday', verseId: 'john-3-16', icon: '✝' },
    [easter]: { name: 'Easter Sunday', verseId: 'john-11-25', icon: '✿' },
    [addDays(easter, 39)]: { name: 'Ascension', verseId: 'acts-1-8', icon: '↑' },
    [addDays(easter, 49)]: { name: 'Pentecost', verseId: 'acts-1-8', icon: '♨' },
  };
}
export function holidayFor(day: string): ChristianDay | undefined {
  return christianDays(parseDate(day).getFullYear())[day];
}
// A year-round reading schedule using the existing offline KJV catalog.
const monthlyVerseSchedule = [
  ['proverbs-3-5', 'james-1-5', 'psalm-119-105', 'micah-6-8'],
  ['1-corinthians-13-4', 'ephesians-4-32', 'john-13-34', 'romans-12-18'],
  ['matthew-6-33', 'psalm-46-1', 'matthew-11-28', 'proverbs-4-23'],
  ['john-11-25', 'john-3-16', 'john-14-27', 'colossians-3-2'],
  ['acts-1-8', 'james-1-19', 'micah-6-8', 'ephesians-4-32'],
  ['1-peter-5-7', 'philippians-4-6', 'john-14-27', 'psalm-46-1'],
  ['proverbs-21-5', 'proverbs-3-9', 'proverbs-3-5', 'matthew-6-21'],
  ['luke-12-15', '1-timothy-6-6', 'hebrews-13-5', 'matthew-6-19'],
  ['james-1-5', 'psalm-119-105', 'james-1-19', 'proverbs-4-23'],
  ['romans-12-18', 'ephesians-4-32', 'micah-6-8', '1-corinthians-13-4'],
  ['philippians-4-6', 'proverbs-3-9', '1-timothy-6-6', 'matthew-6-24'],
  ['luke-2-11', 'john-3-16', 'john-14-27', 'matthew-11-28'],
];
export function dailyVerse(day: string): Verse {
  const holiday = holidayFor(day);
  if (holiday) return verses[holiday.verseId];
  const date = parseDate(day);
  const readings = monthlyVerseSchedule[date.getMonth()];
  return verses[readings[(date.getDate() - 1) % readings.length]];
}
export function parseGuidanceResponse(value: unknown): GuidanceCard[] {
  if (!value || typeof value !== 'object' || !('cards' in value) || !Array.isArray(value.cards) || value.cards.length !== 5) throw new Error('Invalid guidance');
  const ids = new Set<string>();
  return value.cards.map(card => {
    if (!card || typeof card.verseId !== 'string' || !Object.prototype.hasOwnProperty.call(verses, card.verseId) || ids.has(card.verseId) || typeof card.explanation !== 'string' || typeof card.goal !== 'string' || !card.explanation.trim() || !card.goal.trim()) throw new Error('Invalid guidance');
    ids.add(card.verseId);
    return { verse: verses[card.verseId], explanation: card.explanation, goal: card.goal };
  });
}
