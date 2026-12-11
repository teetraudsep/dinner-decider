import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import type { Dinner } from '@/lib/dinner';

type Props = {
  dinner: Dinner;
  height: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * A food photo of the dinner (from Unsplash or Pexels, found by the server), with
 * the photographer credit those sites ask for. With no photo, or if it fails to load,
 * it shows the dish name on a plain coloured card instead.
 */
export function DishPhoto({ dinner, height, style }: Props) {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  const photo = failed ? null : dinner.photo;

  if (!photo) {
    return (
      <View style={[styles.card, { height, backgroundColor: theme.dishBg }, style]}>
        <ThemedText type="title" color="dishText" style={styles.center}>
          {dinner.shortName}
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, style]}>
      <Image
        source={{ uri: photo.url }}
        style={[styles.card, { height, backgroundColor: theme.dishBg }]}
        contentFit="cover"
        transition={200}
        accessibilityLabel={`Photo of ${dinner.shortName}`}
        onError={() => setFailed(true)}
      />
      <ThemedText
        type="caption"
        color="ink2"
        accessibilityRole="link"
        onPress={() => WebBrowser.openBrowserAsync(photo.pageUrl)}>
        Photo: {photo.photographer} on {photo.source} · similar dish
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  card: {
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    overflow: 'hidden',
  },
  center: { textAlign: 'center' },
});
