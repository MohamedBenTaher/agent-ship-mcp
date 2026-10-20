import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SKIP = new Set([
  'node_modules',
  'build',
  '.dart_tool',
  'Pods',
  '.gradle',
  'dist',
  '.git',
  'coverage',
  'DerivedData',
]);

const SOURCE_EXT = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.dart',
  '.swift',
  '.m',
  '.mm',
  '.kt',
  '.java',
  '.kts',
]);

const MAX_SOURCE_BYTES = 1_000_000;

/**
 * Purpose-string needs come from app source, not from dependency names.
 * A package listed in package.json or pubspec.yaml is not a use of the API.
 */
const CODE_RULES: ReadonlyArray<{ key: string; pattern: RegExp }> = [
  {
    key: 'NSCameraUsageDescription',
    pattern:
      /expo-camera|react-native-vision-camera|react-native-image-picker|launchCameraAsync|ImagePicker\.launchCamera|\blaunchCamera\b|AVCaptureDevice|UIImagePickerController|package:camera\/|ImageSource\.camera|\bCameraView\b|\bCameraController\b/,
  },
  {
    key: 'NSPhotoLibraryUsageDescription',
    pattern:
      /expo-image-picker|expo-media-library|launchImageLibraryAsync|ImagePicker\.launchImageLibrary|\blaunchImageLibrary\b|PHPhotoLibrary|package:image_picker\/|ImageSource\.gallery|PHAsset\.fetchAssets/,
  },
  {
    key: 'NSPhotoLibraryAddUsageDescription',
    pattern:
      /saveToLibraryAsync|UIImageWriteToSavedPhotosAlbum|PHAssetChangeRequest|createAssetFromImage/,
  },
  {
    key: 'NSMicrophoneUsageDescription',
    pattern:
      /expo-av|expo-audio|requestRecordingPermissionsAsync|AVAudioRecorder|AVCaptureDevice.*audio|package:record\/|package:record_android\/|\bAudioRecorder\b|requestMicrophonePermission/,
  },
  {
    key: 'NSLocationWhenInUseUsageDescription',
    pattern:
      /expo-location|react-native-geolocation|package:geolocator\/|package:location\/|\bGeolocator\b|CLLocationManager|getCurrentPositionAsync|requestWhenInUseAuthorization|requestForegroundPermissionsAsync/,
  },
  {
    key: 'NSLocationAlwaysAndWhenInUseUsageDescription',
    pattern:
      /requestAlwaysAuthorization|requestBackgroundPermissionsAsync|startLocationUpdatesAsync|allowBackgroundLocationUpdates|getPositionStream/,
  },
  {
    key: 'NSContactsUsageDescription',
    pattern:
      /expo-contacts|react-native-contacts|package:flutter_contacts\/|package:contacts_service\/|\bCNContactStore\b|Contacts\.getContactsAsync/,
  },
  {
    key: 'NSCalendarsUsageDescription',
    pattern: /expo-calendar|package:device_calendar\/|\bEKEventStore\b|Calendar\.getCalendarsAsync/,
  },
  {
    key: 'NSFaceIDUsageDescription',
    pattern:
      /expo-local-authentication|package:local_auth\/|\bLAContext\b|LocalAuthentication\.authenticateAsync/,
  },
  {
    key: 'NSUserTrackingUsageDescription',
    pattern:
      /expo-tracking-transparency|package:app_tracking_transparency\/|\bATTrackingManager\b|requestTrackingPermissionsAsync/,
  },
  {
    key: 'NSBluetoothAlwaysUsageDescription',
    pattern:
      /react-native-ble-plx|package:flutter_blue_plus\/|\bCBCentralManager\b|BleManager|requestBluetoothPermissionsAsync/,
  },
  {
    key: 'NSMotionUsageDescription',
    pattern: /expo-sensors|package:sensors_plus\/|\bCMMotionManager\b|Accelerometer\.|Gyroscope\./,
  },
  {
    key: 'NSSpeechRecognitionUsageDescription',
    pattern:
      /package:speech_to_text\/|\bSFSpeechRecognizer\b|requestSpeechRecognitionPermission|Speech\.requestPermissionsAsync/,
  },
];

export function referencedIosUsageKeys(dir: string): string[] {
  const keys = new Set<string>();
  scanTree(path.resolve(dir), keys);
  return [...keys];
}

function scanTree(dir: string, keys: Set<string>): void {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP.has(entry)) {
      continue;
    }
    const next = path.join(dir, entry);
    const stat = safeLstat(next);
    if (!stat || stat.isSymbolicLink()) {
      continue;
    }
    if (stat.isDirectory()) {
      scanTree(next, keys);
      continue;
    }
    if (!stat.isFile() || !SOURCE_EXT.has(path.extname(entry)) || stat.size > MAX_SOURCE_BYTES) {
      continue;
    }
    let text = '';
    try {
      text = readFileSync(next, 'utf8');
    } catch {
      continue;
    }
    for (const rule of CODE_RULES) {
      if (rule.pattern.test(text)) {
        keys.add(rule.key);
      }
    }
  }
}

function safeLstat(file: string): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(file);
  } catch {
    return undefined;
  }
}
