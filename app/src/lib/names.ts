/**
 * What short videos are called in the app. This is the only place to change the name.
 * Not "Reels": Meta lists that as its trademark. In the code and the API they are still `reels`.
 */
export const CLIP = 'Scene';
export const CLIPS = 'Scenes';
/** Inside a sentence. */
export const clips = CLIPS.toLowerCase();

/** The contest titles. "Miss World" and "Mr World" are other companies' trademarks: get them cleared, or change them here. */
export const TITLES = {
  nation: { miss: 'Miss Nation', mr: 'Mr. Nation', both: 'Miss / Mr. Nation' },
  world: { miss: 'Miss World', mr: 'Mr. World', both: 'Miss / Mr. World' },
} as const;
