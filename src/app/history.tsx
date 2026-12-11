import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { Chip } from '@/components/chip';
import { Screen, ScreenHeader } from '@/components/screen';
import { Stars } from '@/components/stars';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { historyErrorText, listCookedDinners, whenText, type CookedDinner } from '@/lib/history';

const FILTERS = {
  All: () => true,
  Loved: (stars: number | null) => stars !== null && stars >= 4,
  'Not again': (stars: number | null) => stars !== null && stars <= 2,
} as const;

type Filter = keyof typeof FILTERS;

const rate = (id: string) => router.push({ pathname: '/rate', params: { id } });

export default function HistoryScreen() {
  const theme = useTheme();
  const [filter, setFilter] = useState<Filter>('All');
  const [dinners, setDinners] = useState<CookedDinner[] | null>(null);

  // Reload every time this screen shows, so a new rating appears.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      listCookedDinners()
        .then((list) => active && setDinners(list))
        .catch((e) => {
          if (!active) return;
          setDinners([]);
          Alert.alert('Could not load past dinners', historyErrorText(e));
        });
      return () => {
        active = false;
      };
    }, []),
  );

  // Tonight's dinner, if it was cooked today and not rated yet.
  const latest = dinners?.[0];
  const unratedTonight =
    latest && latest.stars === null && whenText(latest.cookedAt) === 'Today' ? latest : null;
  const meals = (dinners ?? []).filter((m) => m !== unratedTonight && FILTERS[filter](m.stars));

  return (
    <Screen header={<ScreenHeader title="Past dinners" onBack={() => router.dismissTo('/')} />}>
      <View style={styles.filters}>
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <Chip key={f} label={f} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>

      {unratedTonight ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => rate(unratedTonight.id)}
          style={[styles.tonight, { backgroundColor: theme.alertBg, borderColor: theme.alertLine }]}>
          <View style={styles.flex}>
            <ThemedText type="overline" color="alertText">
              TONIGHT · NOT RATED YET
            </ThemedText>
            <ThemedText style={styles.bold}>{unratedTonight.name}</ThemedText>
          </View>
          <View style={[styles.rateIt, { backgroundColor: theme.accent }]}>
            <ThemedText type="small" color="onAccent" style={styles.bold}>
              Rate it
            </ThemedText>
          </View>
        </Pressable>
      ) : null}

      <View style={styles.list}>
        <ThemedText type="overline" color="ink2">
          RECENT
        </ThemedText>
        {dinners === null ? <ActivityIndicator color={theme.accent} /> : null}
        {dinners !== null && meals.length === 0 ? (
          <ThemedText type="small" color="ink2">
            {dinners.length === 0 ? 'No dinners yet. Rate one after you cook it.' : 'Nothing here yet.'}
          </ThemedText>
        ) : null}
        {meals.map((meal) => (
          <Pressable
            key={meal.id}
            accessibilityRole="button"
            accessibilityLabel={`${meal.name}. ${meal.stars ? `${meal.stars} of 5 stars` : 'Not rated'}. Tap to change the rating.`}
            onPress={() => rate(meal.id)}
            style={[styles.meal, { backgroundColor: theme.surface, borderColor: theme.line }]}>
            <View style={styles.mealText}>
              <ThemedText style={[styles.bold, styles.mealName]}>{meal.name}</ThemedText>
              <View style={styles.mealMeta}>
                {meal.stars ? (
                  <Stars value={meal.stars} />
                ) : (
                  <ThemedText type="caption" color="accent">
                    Tap to rate
                  </ThemedText>
                )}
                <ThemedText type="caption" color="ink2">
                  {whenText(meal.cookedAt)}
                </ThemedText>
              </View>
              {meal.tags.length ? (
                <ThemedText type="caption" color="ink2">
                  {meal.tags.join(' · ')}
                </ThemedText>
              ) : null}
              {meal.note ? (
                <ThemedText type="caption" color="ink2" style={styles.note}>
                  “{meal.note}”
                </ThemedText>
              ) : null}
            </View>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  filters: {
    flexDirection: 'row',
    gap: 8,
  },
  tonight: {
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rateIt: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 12,
    justifyContent: 'center',
  },
  list: {
    gap: 8,
  },
  meal: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 12,
    paddingLeft: 16,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mealText: {
    flex: 1,
    gap: 4,
  },
  mealName: {
    fontSize: 16,
  },
  mealMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  note: {
    fontStyle: 'italic',
  },
});
