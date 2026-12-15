import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { effortForServer, TodayPreferences, type TodayChoice } from '@/components/today-preferences';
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
  const [today, setToday] = useState<TodayChoice>({ time: '30 min', cuisines: [], mood: 1, eating: [], guests: 0, effort: 'Any' });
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
          ...effortForServer(today.effort),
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
        <ShopPreview />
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

// A made-up example of what grocery store mode gives, for the locked preview.
const EXAMPLE = {
  name: 'Creamy tomato chicken with rice',
  minutes: 30,
  serves: 4,
  items: [
    'Cherry tomatoes (250 g)',
    'Spinach (1 bag)',
    'Garlic (1 bulb)',
    'Chicken breasts (600 g)',
    'Basmati rice (1 small bag)',
    'Tinned chopped tomatoes (1 tin)',
  ],
  /** Already ticked, to show how the list works. */
  inBasket: 2,
};

/** Free and trial users: a faded example of a decided dinner and its shopping list. */
function ShopPreview() {
  const theme = useTheme();
  const box = { backgroundColor: theme.surface, borderColor: theme.line };
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.preview}>
      <ThemedText type="overline" color="ink2">
        EXAMPLE
      </ThemedText>
      <ThemedText type="headline">{EXAMPLE.name}</ThemedText>
      <ThemedText type="small" color="ink2">
        {EXAMPLE.minutes} min · Easy · Serves {EXAMPLE.serves} · Not spicy
      </ThemedText>
      <ThemedText type="overline" color="ink2" style={styles.listTitle}>
        SHOPPING LIST
      </ThemedText>
      {EXAMPLE.items.map((item, i) => {
        const done = i < EXAMPLE.inBasket;
        return (
          <View key={item} style={[styles.item, box]}>
            <View
              style={[
                styles.tick,
                { borderColor: done ? theme.green : theme.line2 },
                done && { backgroundColor: theme.green },
              ]}>
              {done ? <Icon name="check" color={theme.surface} size={14} /> : null}
            </View>
            <ThemedText color={done ? 'ink3' : 'ink'} style={done && styles.bought}>
              {item}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: {
    gap: 8,
    opacity: 0.55,
  },
  listTitle: {
    marginTop: 10,
  },
  item: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bought: {
    textDecorationLine: 'line-through',
  },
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
