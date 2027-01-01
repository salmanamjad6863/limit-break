import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';

/** Opens the camera, or explains why it can't. Null = no photo was taken. */
export async function takePhoto(opts: ImagePicker.ImagePickerOptions): Promise<ImagePicker.ImagePickerAsset | null> {
  try {
    // iOS rejects launchCameraAsync until camera access has been granted
    const access = await ImagePicker.requestCameraPermissionsAsync();
    if (!access.granted) {
      Alert.alert('Camera is off', 'Allow camera access for LIMITBREAK in your phone’s settings, or choose a photo instead.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => void Linking.openSettings() },
      ]);
      return null;
    }
    const res = await ImagePicker.launchCameraAsync(opts);
    return res.canceled ? null : res.assets[0] ?? null;
  } catch {
    Alert.alert('Camera not available', 'Choose a photo from your library instead.');
    return null;
  }
}
