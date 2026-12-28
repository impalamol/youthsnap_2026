import type { Draft } from './draft';

export type { Draft };

export function readDraft(): Draft | null {
  try {
    return JSON.parse(localStorage.getItem('ys_draft') ?? 'null') as Draft | null;
  } catch {
    return null;
  }
}

export function keepDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem('ys_draft', JSON.stringify(draft));
    else localStorage.removeItem('ys_draft');
  } catch {
    // Without a draft, posting still works.
  }
}
