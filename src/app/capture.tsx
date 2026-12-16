import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FoodLoader } from '@/components/food-loader';
import { Icon } from '@/components/icon';
import { BackButton } from '@/components/screen';
import { CameraColors as C, CenteredColumn, Colors } from '@/constants/theme';
import { hasAiConsent } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { MAX_PHOTOS, uploadPhoto, type LocalPhoto } from '@/lib/ingredients';
import { loadLastList } from '@/lib/last-list';

const ACCENT = Colors.light.accent;

/**
 * Photos are shrunk to JPEG before upload (see uploadPhoto). "Compatible" also asks
 * iOS for library photos as JPEG instead of HEIC, which the server can't read.
 */
const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: 'images',
  quality: 0.8,
  preferredAssetRepresentationMode:
    ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

/**
 * Camera screen, always dark. The shutter opens the phone's camera, "From library"
 * opens the photo library. "Done" uploads the photos and goes to the Confirm screen,
 * which asks the server what food is in them.
 */
export default function CaptureScreen() {
  const { session } = useAuth();
  // "week" when opened from the Weekly planner: the photos plan the whole week.
  const { for: planFor } = useLocalSearchParams<{ for?: string }>();
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [uploading, setUploading] = useState(false);

  const roomLeft = MAX_PHOTOS - photos.length;

  // The list from the last scan (e.g. after going back by mistake): offer to continue
  // with it, so no new scan is needed. Checked each time this screen comes back into view.
  const [lastCount, setLastCount] = useState(0);
  const userId = session?.user.id;
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let active = true;
      loadLastList(userId).then((list) => active && setLastCount(list?.length ?? 0));
      return () => {
        active = false;
      };
    }, [userId]),
  );

  // Nothing goes to the AI until the user has said OK once (Apple guideline 5.1.2(i)).
  useEffect(() => {
    if (!session) return;
    hasAiConsent(session.user.id).then((ok) => {
      if (!ok) router.replace({ pathname: '/ai-consent', params: planFor ? { for: planFor } : {} });
    });
  }, [session, planFor]);

  const addAssets = (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled) return;
    const picked = result.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
    setPhotos((p) => [...p, ...picked].slice(0, MAX_PHOTOS));
  };

  const askForSettings = (what: string) =>
    Alert.alert(
      `Allow ${what}`,
      `Dinner Decider needs ${what} access to see what's in your kitchen. You can turn it on in Settings.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings() },
      ],
    );

  const takePhoto = async () => {
    if (roomLeft <= 0) return;
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return askForSettings('camera');
    addAssets(await ImagePicker.launchCameraAsync(PICKER_OPTIONS));
  };

  const pickFromLibrary = async () => {
    if (roomLeft <= 0) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return askForSettings('photo library');
    addAssets(
      await ImagePicker.launchImageLibraryAsync({
        ...PICKER_OPTIONS,
        allowsMultipleSelection: true,
        selectionLimit: roomLeft,
      }),
    );
  };

  const done = async () => {
    if (!session || photos.length === 0) return;
    setUploading(true);
    try {
      const paths = await Promise.all(photos.map((p) => uploadPhoto(session.user.id, p)));
      router.push({ pathname: '/confirm', params: { photos: paths.join(','), ...(planFor ? { for: planFor } : {}) } });
      setPhotos([]);
    } catch (err) {
      console.warn('Photo upload failed', err);
      Alert.alert('Upload failed', 'Check your internet connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const latest = photos.at(-1);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.column}>
        <View style={styles.header}>
          <BackButton background="rgba(255,255,255,0.12)" borderColor="transparent" color={C.text} />
          <Text style={styles.headerTitle}>Fridge, pantry, shelves</Text>
          <View style={styles.spacer} />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Take photo"
          onPress={takePhoto}
          disabled={uploading || roomLeft <= 0}
          style={styles.viewfinder}>
          {latest ? (
            <Image source={{ uri: latest.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <>
              <Icon name="camera" color={C.muted} size={40} />
              <Text style={styles.viewfinderText}>Tap to take a photo</Text>
              <Text style={styles.tip}>Up to {MAX_PHOTOS} photos</Text>
              <Text style={styles.tip}>Tip: open the door wide, lights on</Text>
            </>
          )}
          {uploading ? (
            <View style={styles.overlay}>
              <FoodLoader />
              <Text style={styles.viewfinderText}>Uploading…</Text>
            </View>
          ) : null}
        </Pressable>

        <View style={styles.thumbs}>
          {photos.slice(-3).map((photo, i) => (
            <Pressable
              key={photo.uri}
              accessibilityRole="button"
              accessibilityLabel="Remove this photo"
              disabled={uploading}
              onPress={() => setPhotos((p) => p.filter((x) => x.uri !== photo.uri))}
              style={[styles.thumb, { backgroundColor: i % 2 ? C.thumbPantry : C.thumbFridge }]}>
              <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <View style={styles.thumbRemove}>
                <Icon name="close" color={C.text} size={12} />
              </View>
            </Pressable>
          ))}
          {roomLeft > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add another photo"
              onPress={takePhoto}
              disabled={uploading}
              style={[styles.thumb, styles.thumbAdd]}>
              <Icon name="plus" color={C.faint} size={22} />
            </Pressable>
          ) : null}
          <Text style={styles.count}>
            {photos.length} of {MAX_PHOTOS} photos
          </Text>
        </View>

        <View style={styles.controls}>
          <Pressable
            accessibilityRole="button"
            onPress={pickFromLibrary}
            disabled={uploading || roomLeft <= 0}
            style={styles.library}>
            <Text style={styles.libraryText}>From library</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            onPress={takePhoto}
            disabled={uploading || roomLeft <= 0}
            style={({ pressed }) => [styles.shutter, pressed && { opacity: 0.7 }]}>
            <View style={styles.shutterInner} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: photos.length === 0 || uploading }}
            onPress={done}
            disabled={photos.length === 0 || uploading}
            style={[styles.done, (photos.length === 0 || uploading) && { opacity: 0.4 }]}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>

        {photos.length === 0 && lastCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({ pathname: '/confirm', params: { resume: '1', ...(planFor ? { for: planFor } : {}) } })
            }
            disabled={uploading}
            style={({ pressed }) => [styles.resume, pressed && { opacity: 0.7 }]}>
            <Text style={styles.resumeText}>
              Continue with your last list ({lastCount} {lastCount === 1 ? 'item' : 'items'})
            </Text>
          </Pressable>
        ) : null}

        {photos.length === 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/confirm', params: planFor ? { for: planFor } : {} })}
            disabled={uploading}
            style={styles.skip}>
            <Text style={styles.skipText}>Skip photos, type ingredients instead</Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: C.bg,
  },
  // Centered column on iPad.
  column: {
    ...CenteredColumn,
    flex: 1,
    paddingHorizontal: 20,
    gap: 18,
  },
  header: {
    paddingTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    color: C.text,
    fontSize: 17,
    fontWeight: 500,
  },
  spacer: { width: 44 },
  viewfinder: {
    flex: 1,
    borderRadius: 24,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.dashed,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(20,26,22,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  viewfinderText: { color: C.muted, fontSize: 15 },
  tip: { color: C.faint, fontSize: 14 },
  thumbs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  thumbRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbAdd: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.dashed,
    justifyContent: 'center',
    paddingBottom: 0,
  },
  resume: {
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  resumeText: { color: '#fff', fontSize: 17, fontWeight: 700, textAlign: 'center' },
  skip: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: -6 },
  skipText: { color: C.text, fontSize: 16, textDecorationLine: 'underline' },
  count: { marginLeft: 'auto', color: C.muted, fontSize: 14 },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
  },
  library: {
    height: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: C.dashed,
    justifyContent: 'center',
  },
  libraryText: { color: C.text, fontSize: 15 },
  shutter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: C.text,
    padding: 4,
  },
  shutterInner: {
    flex: 1,
    borderRadius: 30,
    backgroundColor: C.text,
  },
  done: {
    height: 48,
    paddingHorizontal: 22,
    borderRadius: 24,
    backgroundColor: ACCENT,
    justifyContent: 'center',
  },
  doneText: { color: '#FFFFFF', fontSize: 16, fontWeight: 700 },
});
