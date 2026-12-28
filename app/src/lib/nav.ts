import { router, type Href } from 'expo-router';

/** Closes a page. Opened straight from a link there is nothing to go back to, so then it opens `otherwise`. */
export function goBack(otherwise: Href = '/') {
  if (router.canGoBack()) router.back();
  else router.replace(otherwise);
}
