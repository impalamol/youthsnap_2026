import { File, Paths } from 'expo-file-system';

/** The words of a post that isn't finished, kept on this phone. */
export interface Draft {
  kind: string;
  title: string;
  body: string;
  linkUrl: string;
}
const file = () => new File(Paths.document, 'draft.json');

export function readDraft(): Draft | null {
  try {
    return file().exists ? (JSON.parse(file().textSync()) as Draft) : null;
  } catch {
    return null;
  }
}

export function keepDraft(draft: Draft | null) {
  try {
    if (draft) file().write(JSON.stringify(draft));
    else if (file().exists) file().delete();
  } catch {
    // Without a draft, posting still works.
  }
}
