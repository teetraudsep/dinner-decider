import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { dayName, getAllowance, trialDaysLeft, type Allowance } from '@/lib/allowance';
import { useAuth } from '@/lib/auth';
import {
  buy,
  loadPlans,
  manageSubscription,
  paymentsReady,
  PRIVACY_URL,
  restore,
  TERMS_URL,
  type Plans,
} from '@/lib/purchases';

const PERKS = [
  'Unlimited dinner decisions',
  'Plan the whole week at once',
  'One smart shopping list',
  'Decide right in the grocery store',
  'Keep your favourite dinners',
];

// Shown until Apple's local prices have loaded.
const MONTHLY = '€4.99';
const YEARLY = '€39.99';

const PENDING =
  'Thank you! Your payment went through. Premium switches on within a minute: pull Home down or reopen this screen.';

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
 * Premium is bought here (Apple subscriptions via RevenueCat). The server switches
 * Premium on once RevenueCat tells it about the purchase.
 */
export default function LimitScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const userId = session?.user.id;
  const [allowance, setAllowance] = useState<Allowance | null>(null);
  const [plans, setPlans] = useState<Plans | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAllowance().then(setAllowance);
  }, []);

  useEffect(() => {
    if (!userId || !paymentsReady) return;
    loadPlans(userId)
      .then(setPlans)
      .catch((e) => console.warn('Could not load Premium plans', e));
  }, [userId]);

  const { title, body } = message(allowance);
  const isPremium = allowance?.plan === 'premium';
  const monthly = plans?.monthly;
  const yearly = plans?.yearly;

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      const result = await action();
      if (result === 'premium') {
        // The screen itself turns into "You're Premium" with a "Let's cook!" button,
        // so no extra pop-up is needed.
        setAllowance(await getAllowance());
      } else if (result === 'pending') {
        Alert.alert('Almost there', PENDING);
      } else if (result === 'none') {
        Alert.alert('Nothing to restore', 'We found no Premium subscription for this Apple ID.');
      }
    } catch (e) {
      Alert.alert('Something went wrong', (e as Error).message ?? 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      gap={22}
      contentStyle={styles.content}
      footer={
        <>
          {isPremium ? (
            <>
              <Button label="Let's cook!" onPress={() => router.dismissTo('/')} />
              <Button label="Manage subscription" variant="link" onPress={manageSubscription} />
            </>
          ) : (
            <>
              <Button
                label={`Yearly · ${yearly?.product.priceString ?? YEARLY}/year`}
                onPress={() => yearly && run(() => buy(yearly))}
                disabled={!yearly || busy}
              />
              <Button
                label={`Monthly · ${monthly?.product.priceString ?? MONTHLY}/month`}
                variant="strong"
                onPress={() => monthly && run(() => buy(monthly))}
                disabled={!monthly || busy}
              />
              <ThemedText type="caption" color="ink2" style={styles.center}>
                {paymentsReady
                  ? 'Renews automatically. Cancel any time in your Apple ID settings.'
                  : 'Coming soon'}
              </ThemedText>
              {paymentsReady && (
                <View style={styles.links}>
                  <Button label="Restore purchases" variant="link" onPress={() => run(restore)} disabled={busy} />
                  <Button label="Terms" variant="link" onPress={() => Linking.openURL(TERMS_URL)} />
                  {PRIVACY_URL ? (
                    <Button label="Privacy" variant="link" onPress={() => Linking.openURL(PRIVACY_URL)} />
                  ) : null}
                </View>
              )}
            </>
          )}
          {!isPremium && (
            <Button label="Maybe later" variant="link" onPress={() => router.dismissTo('/')} />
          )}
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
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', columnGap: 16 },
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
