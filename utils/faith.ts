import dailyReadings from '@/data/daily-verses.json';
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
// Reserve February 29 so that all other dates keep their reading every year.
const monthStarts = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];

export function dailyVerse(day: string): Verse {
  const date = parseDate(day);
  return dailyReadings[monthStarts[date.getMonth()] + date.getDate() - 1];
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
