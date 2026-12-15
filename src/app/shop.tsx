import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { TodayPreferences, type TodayChoice } from '@/components/today-preferences';
import { useTheme } from '@/hooks/use-theme';
import { hasAiConsent } from '@/lib/account';
import { getAllowance } from '@/lib/allowance';
import { useAuth } from '@/lib/auth';
import { listFamily } from '@/lib/family';
import { loadProfile } from '@/lib/profile';

/**
 * "I'm in a grocery store" (Premium): no photos. We pick one dinner and give a
 * shopping list for everything, assuming only salt, pepper and oil at home.
 * The server checks Premium too, so this screen can't be used to skip it.
 */
export default function ShopScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const userId = session?.user.id;
  const [premium, setPremium] = useState<boolean | null>(null);
  const [today, setToday] = useState<TodayChoice>({ time: '30 min', cuisines: [], mood: 1, eating: [], guests: 0 });
  const [family, setFamily] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    getAllowance().then((a) => setPremium(a?.plan === 'premium'));
  }, []);

  // Today's preferences start from the Household settings, like on the Confirm screen.
  useEffect(() => {
    if (!userId) return;
    loadProfile(userId)
      .then((p) => setToday((t) => ({ ...t, time: `${p.weeknightMinutes} min`, mood: p.adventurousness })))
      .catch(() => {});
    listFamily()
      .then((members) => {
        setFamily(members);
        const eating = members.filter((m) => m.eatingTonight).map((m) => m.id);
        setToday((t) => ({ ...t, eating: eating.length ? eating : members.map((m) => m.id) }));
      })
      .catch(() => {});
  }, [userId]);

  const decide = async () => {
    if (!userId) return;
    // Household details go to the AI, so ask for the OK first (once), as with photos.
    if (!(await hasAiConsent(userId))) {
      router.push({ pathname: '/ai-consent', params: { for: 'shop' } });
      return;
    }
    router.push({
      pathname: '/suggestion',
      params: {
        today: JSON.stringify({
          shop: true,
          minutes: parseInt(today.time, 10),
          cuisines: today.cuisines,
          adventure: today.mood,
          ...(family.length ? { eating: today.eating } : {}),
          guests: today.guests,
        }),
      },
    });
  };

  const header = <ScreenHeader title="I'm in a grocery store" />;

  if (premium === null) {
    return (
      <Screen header={header}>
        <View style={styles.waiting}>
          <ActivityIndicator color={theme.ink2} size="large" />
        </View>
      </Screen>
    );
  }

  if (!premium) {
    return (
      <Screen
        header={header}
        footer={
          <View style={[styles.lockCard, { backgroundColor: theme.surface }]}>
            <View style={styles.lockTitle}>
              <Icon name="lock" color={theme.accent} size={20} />
              <ThemedText type="brand" style={styles.lockHeading}>
                Decide in the shop
              </ThemedText>
            </View>
            <ThemedText color="body" style={styles.text}>
              Standing in the shop with no idea? We pick tonight&apos;s dinner and give you the
              shopping list.
            </ThemedText>
            <Button label="Unlock with Premium" onPress={() => router.push('/limit')} />
          </View>
        }>
        <View style={styles.hero}>
          <Icon name="cart" color={theme.ink3} size={64} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      header={header}
      gap={16}
      footer={
        <Button
          label="Decide dinner"
          icon={<Icon name="cart" color={theme.onAccent} size={22} />}
          onPress={decide}
        />
      }>
      <View style={styles.hero}>
        <Icon name="cart" color={theme.accent} size={64} />
      </View>
      <ThemedText type="headline">We&apos;ll decide, you shop</ThemedText>
      <ThemedText color="body" style={styles.text}>
        We pick one dinner for tonight and give you a shopping list for all of it. At home you only
        need salt, pepper and oil.
      </ThemedText>
      <TodayPreferences value={today} onChange={setToday} family={family} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  waiting: {
    flex: 1,
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  text: {
    fontSize: 16,
    lineHeight: 23,
  },
  lockCard: {
    borderRadius: 24,
    padding: 22,
    gap: 12,
    shadowColor: '#1B2620',
    shadowOpacity: 0.14,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8,
  },
  lockTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lockHeading: {
    fontSize: 21,
  },
});
