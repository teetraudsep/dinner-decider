import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AllergyNote } from '@/components/allergy-note';
import { FoodLoader } from '@/components/food-loader';
import { Button } from '@/components/button';
import { DishPhoto } from '@/components/dish-photo';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { clearDecision, LimitReachedError } from '@/lib/allowance';
import { effortLabel, effortText, setChosenDinner, spiceLabel, spiceText, suggestDinner, type Dinner, type Today } from '@/lib/dinner';
import type { Ingredient } from '@/lib/ingredients';
import { clearLastList } from '@/lib/last-list';
import { MAX_SERVES, scaleDinner } from '@/lib/servings';

export default function SuggestionScreen() {
  const theme = useTheme();
  // The ingredients the user confirmed on the Confirm screen, as JSON.
  const params = useLocalSearchParams<{ ingredients?: string; today?: string }>();
  // "Today's preferences" from the Confirm screen (time, cuisine, comfort vs adventurous).
  const today = useMemo<Today>(() => {
    try {
      return JSON.parse(params.today ?? '{}');
    } catch {
      return {};
    }
  }, [params.today]);
  // Grocery store mode (Premium): no ingredients, everything goes on the shopping list.
  const shop = today.shop === true;
  const ingredients = useMemo<Ingredient[]>(() => {
    try {
      return JSON.parse(params.ingredients ?? '[]');
    } catch {
      return [];
    }
  }, [params.ingredients]);

  // One idea, or three to pick from for Premium.
  const [options, setOptions] = useState<Dinner[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const suggested = options ? (options.length === 1 ? options[0] : picked !== null ? options[picked] : null) : null;
  // How many people tonight: starts at what the server picked, and the user can change it.
  // Kept with the dinner it was set for, so a new idea starts at its own number again.
  const [servesFor, setServesFor] = useState<{ dinner: Dinner; serves: number } | null>(null);
  // The dinner with amounts changed for that many people (the same dinner if unchanged).
  const dinner = useMemo(
    () =>
      suggested && servesFor?.dinner === suggested ? scaleDinner(suggested, servesFor.serves) : suggested,
    [suggested, servesFor],
  );
  const setServes = (serves: number) => {
    if (suggested) setServesFor({ dinner: suggested, serves });
  };
  const [errorText, setErrorText] = useState('');
  // Dishes already shown, so "Something else" never repeats one.
  const [shown, setShown] = useState<string[]>([]);
  // Their cuisines, so "Something else" tries a different cuisine too.
  const [shownCuisines, setShownCuisines] = useState<string[]>([]);
  const [request, setRequest] = useState(0);
  // Ideas left for this dinner (free and trial users), for the gentle note below.
  const [ideasLeft, setIdeasLeft] = useState<number | null>(null);
  // Grocery store mode: shopping list items ticked off in the shop (by their place in the list).
  const [inBasket, setInBasket] = useState<number[]>([]);
  const toggleBasket = (i: number) =>
    setInBasket((list) => (list.includes(i) ? list.filter((x) => x !== i) : [...list, i]));
  const ready = shop || ingredients.length > 0;

  // Ask the server (and Claude) for one dinner. Runs again for "Something else".
  useEffect(() => {
    if (!ready) return;
    let active = true;
    suggestDinner(ingredients, shown, today, shownCuisines)
      .then(({ dinners: list, ideasLeft: left }) => {
        if (!active) return;
        setOptions(list);
        setIdeasLeft(left);
        setPicked(null);
        setInBasket([]);
        setShown((names) => [...names, ...list.map((d) => d.name)]);
        setShownCuisines((seen) => [...seen, ...list.map((d) => d.cuisine ?? '').filter(Boolean)]);
      })
      .catch((err: Error) => {
        if (!active) return;
        if (err instanceof LimitReachedError) router.replace('/limit');
        else setErrorText(err.message);
      });
    return () => {
      active = false;
    };
    // `shown` and `shownCuisines` are read, not watched: only a new request should ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingredients, today, request, ready]);

  // Clear the screen and ask again (for "Something else" and "Try again").
  const askAgain = () => {
    setOptions(null);
    setPicked(null);
    setInBasket([]);
    setErrorText('');
    setRequest((n) => n + 1);
  };

  const pill = [styles.pill, { backgroundColor: theme.surface, borderColor: theme.line }];

  // Premium: three ideas to pick from.
  if (options && options.length > 1 && !dinner) {
    return (
      <Screen
        header={<ScreenHeader title="Pick tonight's dinner" layout="center" />}
        gap={14}
        footer={<Button label="Something else" variant="link" onPress={askAgain} />}>
        {options.map((option, i) => (
          <Pressable
            key={option.name}
            accessibilityRole="button"
            accessibilityLabel={[option.name, `${option.minutes} minutes`, effortLabel(option.effort)].filter(Boolean).join(', ')}
            onPress={() => setPicked(i)}
            style={[styles.option, { backgroundColor: theme.surface, borderColor: theme.line }]}>
            <DishPhoto dinner={option} height={120} />
            <View style={styles.optionText}>
              <ThemedText type="label" style={styles.optionName}>
                {option.name}
              </ThemedText>
              <ThemedText type="small" color="ink2">
                {[`${option.minutes} min`, effortText(option.effort), spiceText(option.spice)].filter(Boolean).join(' · ')}
              </ThemedText>
              <ThemedText type="small" color="body" numberOfLines={2}>
                {option.why}
              </ThemedText>
            </View>
          </Pressable>
        ))}
      </Screen>
    );
  }

  if (!dinner) {
    const message = !ready ? 'No ingredients yet. Go back and add a few.' : errorText;
    return (
      <Screen header={<ScreenHeader title="Tonight's dinner" layout="center" />}>
        <View style={styles.waiting} accessibilityLiveRegion="polite">
          {message ? (
            <>
              <ThemedText color="ink2" style={styles.center}>
                {message}
              </ThemedText>
              {ready && (
                <Button label="Try again" variant="link" onPress={askAgain} />
              )}
            </>
          ) : (
            <>
              <FoodLoader />
              <ThemedText color="ink2">
                {shop ? 'Picking dinner and your shopping list…' : "Picking tonight's dinner…"}
              </ThemedText>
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
              clearLastList();
              router.push('/cooking');
            }}
          />
          {options && options.length > 1 ? (
            <Button label="Back to the 3 ideas" variant="link" onPress={() => setPicked(null)} />
          ) : (
            <Button label="Something else" variant="link" onPress={askAgain} />
          )}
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
          <View style={[pill, styles.servesPill]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="One person fewer"
              disabled={dinner.serves <= 1}
              hitSlop={8}
              onPress={() => setServes(Math.max(1, dinner.serves - 1))}
              style={[styles.step, dinner.serves <= 1 && styles.stepOff]}>
              <ThemedText style={styles.stepText}>−</ThemedText>
            </Pressable>
            <ThemedText
              type="small"
              style={styles.pillText}
              accessibilityLiveRegion="polite"
              accessibilityLabel={`Serves ${dinner.serves}`}>
              Serves {dinner.serves}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="One person more"
              disabled={dinner.serves >= MAX_SERVES}
              hitSlop={8}
              onPress={() => setServes(Math.min(MAX_SERVES, dinner.serves + 1))}
              style={[styles.step, dinner.serves >= MAX_SERVES && styles.stepOff]}>
              <ThemedText style={styles.stepText}>+</ThemedText>
            </Pressable>
          </View>
          {dinner.effort ? (
            <View style={pill}>
              <ThemedText type="small" style={styles.pillText} accessibilityLabel={effortLabel(dinner.effort)}>
                {effortText(dinner.effort)}
              </ThemedText>
            </View>
          ) : null}
          <View style={pill}>
            <ThemedText type="small" style={styles.pillText} accessibilityLabel={spiceLabel(dinner.spice)}>
              {spiceText(dinner.spice)}
            </ThemedText>
          </View>
        </View>
        <ThemedText color="body">{dinner.why}</ThemedText>
        {shop && dinner.buy?.length ? (
          <View style={styles.shopping}>
            <ThemedText type="overline" color="ink2">
              SHOPPING LIST · TAP WHEN IN YOUR BASKET
            </ThemedText>
            {dinner.buy.map((item, i) => {
              const done = inBasket.includes(i);
              return (
                <Pressable
                  key={`${i}-${item}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: done }}
                  accessibilityLabel={item}
                  onPress={() => toggleBasket(i)}
                  style={[styles.item, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                  <View
                    style={[
                      styles.tick,
                      { borderColor: done ? theme.green : theme.line2 },
                      done && { backgroundColor: theme.green },
                    ]}>
                    {done ? <Icon name="check" color={theme.surface} size={14} /> : null}
                  </View>
                  <ThemedText color={done ? 'ink3' : 'ink'} style={[styles.itemText, done && styles.bought]}>
                    {item}
                  </ThemedText>
                </Pressable>
              );
            })}
            <ThemedText type="small" color="ink2">
              At home you only need salt, pepper and oil.
            </ThemedText>
          </View>
        ) : (
          <ThemedText type="small" color="ink2">
            {dinner.toBuy}
          </ThemedText>
        )}
        <AllergyNote />
        {ideasNote(ideasLeft) && (
          <ThemedText type="small" color="ink2" accessibilityLiveRegion="polite">
            {ideasNote(ideasLeft)}
          </ThemedText>
        )}
      </View>
    </Screen>
  );
}

// A dinner has 15 ideas. From the 10th idea on, say gently how many are left.
const NOTE_FROM_LEFT = 5;

function ideasNote(left: number | null): string | null {
  if (left === null || left > NOTE_FROM_LEFT) return null;
  if (left === 0) return 'That was the last idea for this dinner. Asking for something else starts a new dinner.';
  if (left === 1) return 'You have 1 more idea for this dinner.';
  return `You have ${left} more ideas for this dinner.`;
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
  option: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  optionText: {
    padding: 14,
    gap: 4,
  },
  optionName: {
    fontSize: 18,
    lineHeight: 24,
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
  servesPill: {
    paddingHorizontal: 2,
    gap: 2,
  },
  step: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: {
    opacity: 0.3,
  },
  shopping: {
    gap: 8,
  },
  item: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  itemText: {
    flex: 1,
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
  stepText: {
    fontSize: 20,
    lineHeight: 22,
    fontWeight: 600,
  },
});
