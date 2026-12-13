import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FoodLoader } from '@/components/food-loader';
import { Button } from '@/components/button';
import { DishPhoto } from '@/components/dish-photo';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { clearDecision, LimitReachedError } from '@/lib/allowance';
import { setChosenDinner, spiceLabel, spiceText, suggestDinner, type Dinner } from '@/lib/dinner';
import type { Ingredient } from '@/lib/ingredients';

export default function SuggestionScreen() {
  const theme = useTheme();
  // The ingredients the user confirmed on the Confirm screen, as JSON.
  const params = useLocalSearchParams<{ ingredients?: string; minutes?: string; protein?: string }>();
  // "How much time tonight?" from the Confirm screen.
  const minutes = Number(params.minutes) || undefined;
  const ingredients = useMemo<Ingredient[]>(() => {
    try {
      return JSON.parse(params.ingredients ?? '[]');
    } catch {
      return [];
    }
  }, [params.ingredients]);

  const [dinner, setDinner] = useState<Dinner | null>(null);
  const [errorText, setErrorText] = useState('');
  // Dishes already shown, so "Something else" never repeats one.
  const [shown, setShown] = useState<string[]>([]);
  const [request, setRequest] = useState(0);

  // Ask the server (and Claude) for one dinner. Runs again for "Something else".
  useEffect(() => {
    if (ingredients.length === 0) return;
    let active = true;
    suggestDinner(ingredients, shown, minutes, params.protein || undefined)
      .then((d) => {
        if (!active) return;
        setDinner(d);
        setShown((list) => [...list, d.name]);
      })
      .catch((err: Error) => {
        if (!active) return;
        if (err instanceof LimitReachedError) router.replace('/limit');
        else setErrorText(err.message);
      });
    return () => {
      active = false;
    };
    // `shown` is read, not watched: only a new request should ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingredients, request]);

  // Clear the screen and ask again (for "Something else" and "Try again").
  const askAgain = () => {
    setDinner(null);
    setErrorText('');
    setRequest((n) => n + 1);
  };

  const pill = [styles.pill, { backgroundColor: theme.surface, borderColor: theme.line }];

  if (!dinner) {
    const message = ingredients.length === 0 ? 'No ingredients yet. Go back and add a few.' : errorText;
    return (
      <Screen header={<ScreenHeader title="Tonight's dinner" layout="center" />}>
        <View style={styles.waiting} accessibilityLiveRegion="polite">
          {message ? (
            <>
              <ThemedText color="ink2" style={styles.center}>
                {message}
              </ThemedText>
              {ingredients.length > 0 && (
                <Button label="Try again" variant="link" onPress={askAgain} />
              )}
            </>
          ) : (
            <>
              <FoodLoader />
              <ThemedText color="ink2">Picking tonight&apos;s dinner…</ThemedText>
            </>
          )}
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      header={<ScreenHeader title="Tonight's dinner" layout="center" />}
      gap={22}
      footer={
        <>
          <Button
            label="Cook this"
            onPress={() => {
              setChosenDinner(dinner);
              // This dinner is decided: the next scan starts a new one.
              clearDecision();
              router.push('/cooking');
            }}
          />
          <Button label="Something else" variant="link" onPress={askAgain} />
        </>
      }>
      <DishPhoto dinner={dinner} height={230} />

      <View style={styles.details}>
        <ThemedText type="hero" accessibilityRole="header">
          {dinner.name}
        </ThemedText>
        <View style={styles.pills}>
          <View style={pill}>
            <Icon name="clock" color={theme.ink} size={15} />
            <ThemedText type="small" style={styles.pillText}>
              {dinner.minutes} min
            </ThemedText>
          </View>
          <View style={pill}>
            <ThemedText type="small" style={styles.pillText}>
              Serves {dinner.serves}
            </ThemedText>
          </View>
          <View style={pill}>
            <ThemedText type="small" style={styles.pillText} accessibilityLabel={spiceLabel(dinner.spice)}>
              {spiceText(dinner.spice)}
            </ThemedText>
          </View>
        </View>
        <ThemedText color="body">{dinner.why}</ThemedText>
        <ThemedText type="small" color="ink2">
          {dinner.toBuy}
        </ThemedText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  waiting: {
    flex: 1,
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  center: {
    textAlign: 'center',
  },
  details: {
    gap: 12,
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillText: {
    fontWeight: 500,
  },
});
