import { Image } from 'expo-image';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { photoErrorText, pickDinnerPhoto, saveDinnerPhoto } from '@/lib/dinner-photo';

type Props = {
  /** The cooked dinner's row id (it may still be saving, so this can wait for it). */
  dinnerId: () => Promise<string | null>;
  /** The current photo's link, or null. */
  photoUrl: string | null;
  onSaved: (url: string) => void;
};

/**
 * "Add a photo" on the Rate screen: one photo per dinner. Tapping asks camera or
 * library, then shrinks and saves it straight away. A new photo replaces the old one.
 */
export function DinnerPhotoButton({ dinnerId, photoUrl, onSaved }: Props) {
  const theme = useTheme();
  const { session } = useAuth();
  const [saving, setSaving] = useState(false);

  const save = async (from: 'camera' | 'library') => {
    const photo = await pickDinnerPhoto(from);
    if (!photo || !session) return;
    setSaving(true);
    try {
      const id = await dinnerId();
      if (!id) throw new Error('This dinner is not saved yet. Please try again.');
      onSaved(await saveDinnerPhoto(session.user.id, id, photo));
    } catch (e) {
      Alert.alert('Could not save the photo', photoErrorText(e));
    } finally {
      setSaving(false);
    }
  };

  const ask = () => {
    if (saving) return;
    const title = photoUrl ? 'Change the photo' : 'Add a photo of your dinner';
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title, options: ['Take photo', 'Choose from library', 'Cancel'], cancelButtonIndex: 2 },
        (i) => {
          if (i === 0) save('camera');
          if (i === 1) save('library');
        },
      );
    } else {
      Alert.alert(title, undefined, [
        { text: 'Take photo', onPress: () => save('camera') },
        { text: 'Choose from library', onPress: () => save('library') },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  if (photoUrl) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Your dinner photo. Tap to change it"
        onPress={ask}
        style={({ pressed }) => [styles.wrap, pressed && styles.pressed]}>
        <Image
          source={{ uri: photoUrl }}
          style={[styles.photo, { backgroundColor: theme.dishBg }]}
          contentFit="cover"
          transition={200}
        />
        <ThemedText type="caption" color="accent" style={styles.bold}>
          {saving ? 'Saving photo…' : 'Change photo'}
        </ThemedText>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add a photo of your dinner"
      onPress={ask}
      disabled={saving}
      style={({ pressed }) => [
        styles.add,
        { borderColor: theme.line3, backgroundColor: theme.surface },
        pressed && styles.pressed,
      ]}>
      <Icon name="camera" color={theme.ink2} size={24} />
      <View>
        <ThemedText style={styles.bold}>{saving ? 'Saving photo…' : 'Add a photo'}</ThemedText>
        <ThemedText type="caption" color="ink2">
          Optional · one per dinner
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  photo: { height: 180, borderRadius: 20 },
  add: {
    minHeight: 64,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  bold: { fontWeight: 700 },
  pressed: { opacity: 0.7 },
});
