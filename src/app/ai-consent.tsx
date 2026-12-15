import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen, ScreenHeader, goBack } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { giveAiConsent } from '@/lib/account';
import { useAuth } from '@/lib/auth';

/** What is sent, in plain words. Keep in line with the privacy policy. */
const SENT = [
  'The photos you take of your fridge and pantry',
  'The ingredients you confirm or type',
  "Your household settings: allergies, picky eaters, cooking time, spice level and favourite cuisines",
  "Family members you add: their first name, age, likes, dislikes and allergies",
];

/**
 * Asked once, before the first photo or ingredient list goes to the AI.
 * Apple requires a clear OK before personal data is shared with a third-party AI.
 */
export default function AiConsentScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const { for: planFor } = useLocalSearchParams<{ for?: string }>();
  const [saving, setSaving] = useState(false);

  const agree = async () => {
    if (!session) return;
    setSaving(true);
    try {
      await giveAiConsent(session.user.id);
      // From grocery store mode: back to that screen (no photos there).
      if (planFor === 'shop') router.replace('/shop');
      else router.replace({ pathname: '/capture', params: planFor ? { for: planFor } : {} });
    } catch {
      Alert.alert('Something went wrong', 'Please try again.');
      setSaving(false);
    }
  };

  return (
    <Screen
      header={<ScreenHeader title="Before we start" />}
      gap={18}
      footer={
        <>
          <Button label="I agree" onPress={agree} disabled={saving} />
          <Button label="Not now" variant="link" onPress={goBack} />
        </>
      }>
      <ThemedText color="body">
        To decide your dinner, Dinner Decider sends some information to Claude, an AI service made by
        Anthropic:
      </ThemedText>

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.line2 }]}>
        {SENT.map((line) => (
          <ThemedText key={line} type="small" color="body">
            • {line}
          </ThemedText>
        ))}
      </View>

      <ThemedText type="small" color="ink2">
        Anthropic uses it only to answer, and does not use it to train its AI. Fridge photos are deleted
        from our server as soon as the food is found. Please don&apos;t photograph people or documents.
      </ThemedText>

      <ThemedText type="small" color="ink2">
        Dinner ideas are made by AI and can contain mistakes. Always check ingredient labels for allergens
        yourself.
      </ThemedText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
});
