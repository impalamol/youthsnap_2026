import { Stack, useLocalSearchParams } from 'expo-router';

import { ProfileView } from '@/components/profile-view';

export default function UserScreen() {
  const { snapname } = useLocalSearchParams<{ snapname: string }>();
  return (
    <>
      <Stack.Screen options={{ title: `@${snapname}` }} />
      <ProfileView snapname={snapname} />
    </>
  );
}
