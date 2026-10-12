import { Redirect } from 'expo-router';

/** Placeholder route — the Create tab opens the /compose modal instead (see the tab listener). */
export default function CreateTab() {
  return <Redirect href="/compose" />;
}
