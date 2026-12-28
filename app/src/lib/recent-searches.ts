import { settingStore } from './storage';

const KEPT = 6;

/** The last searches, kept on this phone only. */
export function recentSearches(): string[] {
  try {
    return JSON.parse(settingStore.get('searches') || '[]') as string[];
  } catch {
    return [];
  }
}

function keep(list: string[]) {
  try {
    settingStore.set('searches', JSON.stringify(list));
  } catch {
    // Searching works without it.
  }
  return list;
}

/** What was typed on the way to this one ("ana" before "ananya") goes. */
export const rememberSearch = (text: string) =>
  keep([text.slice(0, 60), ...recentSearches().filter((x) => !text.toLowerCase().startsWith(x.toLowerCase()))].slice(0, KEPT));

export const forgetSearches = (text?: string) => keep(text ? recentSearches().filter((x) => x !== text) : []);
