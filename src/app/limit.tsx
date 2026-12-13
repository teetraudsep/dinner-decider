import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { dayName, getAllowance, trialDaysLeft, type Allowance } from '@/lib/allowance';

const PERKS = [
  'Unlimited dinner decisions',
  'Plan the whole week at once',
  'One smart shopping list',
  'Keep your favourite dinners',
];

// Planned prices. Payments come later via Apple in-app subscriptions.
const MONTHLY = '€6.99';
const YEARLY = '€49.99';

/** Headline and one line under it, depending on where the user stands. */
function message(a: Allowance | null): { title: string; body: string } {
  if (a?.plan === 'free' && !a.can_decide) {
    return {
      title: "That's your free dinner this week",
      body: a.next_free_at
        ? `Your next free dinner is ready ${dayName(a.next_free_at)}. Or let us decide every night.`
        : 'It comes back in a few days. Or let us decide every night.',
    };
  }
  if (a?.plan === 'trial') {
    const left = trialDaysLeft(a);
    const days = `${left} more ${left === 1 ? 'day' : 'days'}`;
    if (!a.can_decide) {
      return {
        title: "That's today's free dinner",
        body: `${a.next_free_at ? `Your next one is ready ${dayName(a.next_free_at)}. ` : ''}Your free trial runs ${days}, with 1 dinner a day. Or let us decide as often as you like.`,
      };
    }
    return {
      title: 'Your free trial is on',
      body: `You get 1 dinner a day for ${days}. After that it's 1 free dinner a week, or go Premium.`,
    };
  }
  if (a?.plan === 'premium') {
    return { title: "You're Premium", body: 'Unlimited dinners, every night. Thank you!' };
  }
  return {
    title: 'Let us decide every night',
    body: 'You get 1 free dinner a week. Premium decides as often as you like.',
  };
}

/**
 * Shown when the free weekly limit is used up (and from the locked planner).
 * The server decides the limit; this screen only explains it.
 * Payments come later via Apple in-app subscriptions, so the buy button is disabled for now.
 */
export default function LimitScreen() {
  const theme = useTheme();
  const [allowance, setAllowance] = useState<Allowance | null>(null);

  useEffect(() => {
    getAllowance().then(setAllowance);
  }, []);

  const { title, body } = message(allowance);

  return (
    <Screen
      gap={22}
      contentStyle={styles.content}
      footer={
        <>
          <Button label={`Go Premium · ${MONTHLY}/month`} onPress={() => {}} disabled />
          <ThemedText type="caption" color="ink2" style={styles.center}>
            or {YEARLY}/year · coming soon
          </ThemedText>
          <Button label="Maybe later" variant="link" onPress={() => router.dismissTo('/')} />
        </>
      }>
      <View style={[styles.check, { backgroundColor: theme.chip }]}>
        <Icon name="check" color={theme.green} size={32} />
      </View>
      <ThemedText type="headline" accessibilityRole="header">
        {title}
      </ThemedText>
      <ThemedText color="body">{body}</ThemedText>

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.line }]}>
        <ThemedText type="overline" color="accent">
          PREMIUM
        </ThemedText>
        {PERKS.map((perk) => (
          <View key={perk} style={styles.perk}>
            <Icon name="check" color={theme.green} size={18} />
            <ThemedText>{perk}</ThemedText>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 40 },
  center: { textAlign: 'center' },
  check: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  perk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
