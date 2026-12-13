import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { LimitReachedError } from '@/lib/allowance';
import type { Ingredient } from '@/lib/ingredients';
import { getWantedDays, planWeek } from '@/lib/plan';

/** Waits while the server plans the week, then goes back to the Weekly planner. */
export default function PlanWeekScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ ingredients?: string }>();
  const ingredients = useMemo<Ingredient[]>(() => {
    try {
      return JSON.parse(params.ingredients ?? '[]');
    } catch {
      return [];
    }
  }, [params.ingredients]);

  const [errorText, setErrorText] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (ingredients.length === 0) return;
    let active = true;
    planWeek(ingredients)
      .then(() => {
        // The planner loads the new plan when it comes back on screen.
        if (active) router.dismissTo('/planner');
      })
      .catch((err: Error) => {
        if (!active) return;
        if (err instanceof LimitReachedError) router.replace('/limit');
        else setErrorText(err.message);
      });
    return () => {
      active = false;
    };
  }, [ingredients, attempt]);

  const message = ingredients.length === 0 ? 'No ingredients yet. Go back and add a few.' : errorText;

  return (
    <Screen header={<ScreenHeader title="Your week" layout="center" />}>
      <View style={styles.waiting} accessibilityLiveRegion="polite">
        {message ? (
          <>
            <ThemedText color="ink2" style={styles.center}>
              {message}
            </ThemedText>
            {ingredients.length > 0 && (
              <Button
                label="Try again"
                variant="link"
                onPress={() => {
                  setErrorText('');
                  setAttempt((n) => n + 1);
                }}
              />
            )}
          </>
        ) : (
          <>
            <ActivityIndicator color={theme.ink2} size="large" />
            <ThemedText color="ink2" style={styles.center}>
              {`Planning ${getWantedDays()} dinners…\nThis takes about a minute.`}
            </ThemedText>
          </>
        )}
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
});
