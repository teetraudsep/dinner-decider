import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { FoodLoader } from '@/components/food-loader';
import { Chip } from '@/components/chip';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { Stars } from '@/components/stars';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { getAllowance } from '@/lib/allowance';
import { recookDinner, setChosenDinner } from '@/lib/dinner';
import {
  FavoritesNeedPremiumError,
  historyErrorText,
  listCookedDinners,
  setFavorite,
  whenText,
  type CookedDinner,
} from '@/lib/history';

const FILTERS = {
  All: () => true,
  Favourites: (m: CookedDinner) => m.favorite,
  Loved: (m: CookedDinner) => m.stars !== null && m.stars >= 4,
  'Not again': (m: CookedDinner) => m.stars !== null && m.stars <= 2,
} as const;

type Filter = keyof typeof FILTERS;

const rate = (id: string) => router.push({ pathname: '/rate', params: { id } });

export default function HistoryScreen() {
  const theme = useTheme();
  const [filter, setFilter] = useState<Filter>('All');
  const [dinners, setDinners] = useState<CookedDinner[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [isPremium, setIsPremium] = useState(false);

  // Heart a dinner (Premium). Free users see the Premium screen instead.
  const toggleFavorite = (meal: CookedDinner) => {
    if (!isPremium && !meal.favorite) {
      router.push('/limit');
      return;
    }
    const flip = (on: boolean) =>
      setDinners((list) => list && list.map((m) => (m.id === meal.id ? { ...m, favorite: on } : m)));
    flip(!meal.favorite);
    setFavorite(meal.id, !meal.favorite).catch((e) => {
      flip(meal.favorite);
      if (e instanceof FavoritesNeedPremiumError) router.push('/limit');
      else Alert.alert('Could not save', historyErrorText(e));
    });
  };

  // Open the recipe to cook it again (the server re-checks today's allergies).
  const cookAgain = async (meal: CookedDinner) => {
    if (opening) return;
    setOpening(meal.id);
    try {
      // Show the family's own photo (if any) instead of the stock photo.
      setChosenDinner({ ...(await recookDinner(meal.id)), ownPhotoUrl: meal.photoUrl });
      router.push('/cooking');
    } catch (e) {
      Alert.alert("Can't cook this one", (e as Error).message);
    } finally {
      setOpening(null);
    }
  };

  // Reload every time this screen shows, so a new rating appears.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getAllowance().then((a) => active && setIsPremium(a?.plan === 'premium'));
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
  const meals = (dinners ?? []).filter((m) => m !== unratedTonight && FILTERS[filter](m));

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
        {dinners === null ? <FoodLoader size="small" /> : null}
        {dinners !== null && meals.length === 0 ? (
          <ThemedText type="small" color="ink2">
            {dinners.length === 0
              ? 'No dinners yet. Rate one after you cook it.'
              : filter === 'Favourites'
                ? 'Tap the heart on a dinner your family loved to keep it here.'
                : 'Nothing here yet.'}
          </ThemedText>
        ) : null}
        {meals.map((meal) => (
          <View
            key={meal.id}
            style={[styles.meal, { backgroundColor: theme.surface, borderColor: theme.line }]}>
            {meal.photoUrl ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Your photo of ${meal.name}. Tap to change it`}
                onPress={() => rate(meal.id)}>
                <Image
                  source={{ uri: meal.photoUrl }}
                  style={[styles.thumb, { backgroundColor: theme.dishBg }]}
                  contentFit="cover"
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open the recipe for ${meal.name} and cook it again`}
              onPress={() => cookAgain(meal)}
              style={styles.mealText}>
              <ThemedText style={[styles.bold, styles.mealName]}>{meal.name}</ThemedText>
              <View style={styles.mealMeta}>
                {meal.stars ? (
                  <Stars value={meal.stars} />
                ) : (
                  <ThemedText type="caption" color="ink2">
                    Not rated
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
              <ThemedText type="caption" color="accent" style={styles.bold}>
                {opening === meal.id ? 'Opening…' : 'See recipe and cook again ›'}
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                meal.favorite ? `Remove ${meal.name} from favourites` : `Add ${meal.name} to favourites`
              }
              accessibilityState={{ selected: meal.favorite }}
              onPress={() => toggleFavorite(meal)}
              style={[styles.rateButton, { borderColor: theme.line3, backgroundColor: theme.surface }]}>
              <Icon
                name={meal.favorite ? 'heartFilled' : 'heart'}
                color={meal.favorite ? theme.accent : theme.ink3}
                size={20}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Rate ${meal.name} or add a photo`}
              onPress={() => rate(meal.id)}
              style={[styles.rateButton, { borderColor: theme.line3, backgroundColor: theme.surface }]}>
              <Icon name="star" color={theme.star} size={20} />
            </Pressable>
          </View>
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
    flexWrap: 'wrap',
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
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
  },
  rateButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
