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
 * the credit those sites ask for: "Photo by <photographer> on <site>", where the
 * name opens the photographer's profile and the site name opens the site.
 * Your own photo, if you added one, is shown instead.
 * With no photo, or if it fails to load, it shows the dish name on a plain
 * coloured card instead.
 */
export function DishPhoto({ dinner, height, style }: Props) {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  const [ownFailed, setOwnFailed] = useState(false);
  const photo = failed ? null : dinner.photo;

  // The family's own photo of this dinner (cooking a past dinner again) comes first.
  if (dinner.ownPhotoUrl && !ownFailed) {
    return (
      <View style={[styles.wrap, style]}>
        <Image
          source={{ uri: dinner.ownPhotoUrl }}
          style={[styles.card, { height, backgroundColor: theme.dishBg }]}
          contentFit="cover"
          transition={200}
          accessibilityLabel={`Your photo of ${dinner.shortName}`}
          onError={() => setOwnFailed(true)}
        />
        <ThemedText type="caption" color="ink2">
          Your photo
        </ThemedText>
      </View>
    );
  }

  if (!photo) {
    return (
      <View style={[styles.card, { height, backgroundColor: theme.dishBg }, style]}>
        <ThemedText type="title" color="dishText" style={styles.center}>
          {dinner.shortName}
        </ThemedText>
      </View>
    );
  }

  // Dinners saved before the switch to Unsplash have only Pexels fields.
  const site = photo.source ?? 'Pexels';
  const siteUrl = photo.sourceUrl ?? photo.pexelsUrl ?? 'https://www.pexels.com';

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
      <ThemedText type="caption" color="ink2">
        Photo by{' '}
        <ThemedText
          type="caption"
          color="ink2"
          style={styles.link}
          accessibilityRole="link"
          onPress={() => open(photo.photographerUrl)}>
          {photo.photographer}
        </ThemedText>{' '}
        on{' '}
        <ThemedText
          type="caption"
          color="ink2"
          style={styles.link}
          accessibilityRole="link"
          onPress={() => open(siteUrl)}>
          {site}
        </ThemedText>
        {' · similar dish'}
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
  link: { textDecorationLine: 'underline' },
});

function open(url: string) {
  if (url.startsWith('https://')) WebBrowser.openBrowserAsync(url);
}
