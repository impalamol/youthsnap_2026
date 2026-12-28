import * as ImagePicker from 'expo-image-picker';

/**
 * Opens the phone's camera. Resolves to null when the person closes it without using a shot.
 * Photo and video are separate because Android's camera app opens in one mode or the other.
 */
async function capture(options: ImagePicker.ImagePickerOptions): Promise<ImagePicker.ImagePickerAsset | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error(
      permission.canAskAgain
        ? 'YouthSnap needs the camera for this. Try again and tap Allow.'
        : 'The camera is turned off for YouthSnap. You can allow it in your phone’s Settings.',
    );
  }
  const res = await ImagePicker.launchCameraAsync(options);
  return res.canceled ? null : res.assets[0];
}

export const takePhoto = () => capture({ mediaTypes: ['images'], quality: 0.85 });

/** Some camera apps ignore the limit, so callers still check the length. */
export const recordVideo = (maxMs: number) => capture({ mediaTypes: ['videos'], videoMaxDuration: maxMs / 1000 });
