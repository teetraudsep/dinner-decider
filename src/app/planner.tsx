import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { placeholderWeek } from '@/data/placeholder';
import { useTheme } from '@/hooks/use-theme';
import { getAllowance, LimitReachedError } from '@/lib/allowance';
import { effortLabel, effortText, setChosenDinner, spiceLabel, spiceText } from '@/lib/dinner';
import {
  getLatestPlan,
  getWantedDays,
  PLAN_DAY_CHOICES,
  planDayLabel,
  saveChecked,
  saveDone,
  setCookingFromPlan,
  setWantedDays,
  swapPlanDay,
  type MealPlan,
} from '@/lib/plan';

type State =
  | { kind: 'loading' }
  | { kind: 'locked' }
  | { kind: 'error' }
  | { kind: 'ready'; plan: MealPlan | null };

/** Weekly planner: five dinners and one shopping list for Premium; a locked preview otherwise. */
export default function PlannerScreen() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  // Reload whenever the screen comes back, e.g. after a new plan was made.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const allowance = await getAllowance();
        if (allowance?.plan !== 'premium') return active && setState({ kind: 'locked' });
        try {
          const plan = await getLatestPlan();
          if (active) setState({ kind: 'ready', plan });
        } catch (err) {
          console.warn('Could not load the meal plan', err);
          if (active) setState({ kind: 'error' });
        }
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  if (state.kind === 'locked') return <LockedPlanner />;
  return <PremiumPlanner state={state} setPlan={(plan) => setState({ kind: 'ready', plan })} />;
}

function PremiumPlanner({ state, setPlan }: { state: State; setPlan: (plan: MealPlan) => void }) {
  const theme = useTheme();
  const box = { backgroundColor: theme.surface, borderColor: theme.line };
  const header = <ScreenHeader title="Weekly planner" />;
  // Choosing how many dinners, before the photos (also for "Plan a new week").
  const [starting, setStarting] = useState(false);
  const [days, setDays] = useState(getWantedDays());
  const [swapping, setSwapping] = useState<number | null>(null);

  if (state.kind !== 'ready') {
    return (
      <Screen header={header}>
        <View style={styles.waiting}>
          {state.kind === 'error' ? (
            <ThemedText color="ink2" style={styles.center}>
              Could not load your plan. Check your internet connection and try again.
            </ThemedText>
          ) : (
            <ActivityIndicator color={theme.ink2} size="large" />
          )}
        </View>
      </Screen>
    );
  }

  const plan = state.plan;
  if (!plan || starting) {
    return (
      <Screen
        header={header}
        footer={
          <>
            <Button
              label="Plan my week"
              icon={<Icon name="camera" color={theme.onAccent} size={22} />}
              onPress={() => {
                setWantedDays(days);
                setStarting(false);
                router.push({ pathname: '/capture', params: { for: 'week' } });
              }}
            />
            {plan ? <Button label="Keep my plan" variant="link" onPress={() => setStarting(false)} /> : null}
          </>
        }>
        <ThemedText type="headline">Plan the whole week</ThemedText>
        <ThemedText color="body" style={styles.lockText}>
          Snap your fridge once. We&apos;ll plan dinners that use up what you have, plus one
          shopping list.
        </ThemedText>
        <ThemedText type="overline" color="ink2" style={styles.shoppingTitle}>
          HOW MANY DINNERS?
        </ThemedText>
        <View style={styles.dayChoices}>
          {PLAN_DAY_CHOICES.map((n) => (
            <Chip key={n} label={`${n} dinners`} selected={days === n} onPress={() => setDays(n)} />
          ))}
        </View>
      </Screen>
    );
  }

  const toggle = (item: string) => {
    const checked = plan.checked.includes(item)
      ? plan.checked.filter((x) => x !== item)
      : [...plan.checked, item];
    const before = plan;
    setPlan({ ...plan, checked });
    saveChecked(plan.id, checked).catch(() => {
      setPlan(before);
      Alert.alert('Could not save', 'Check your internet connection and try again.');
    });
  };

  const toggleDone = (day: number) => {
    const done = plan.done.includes(day) ? plan.done.filter((d) => d !== day) : [...plan.done, day];
    const before = plan;
    setPlan({ ...plan, done });
    saveDone(plan.id, done).catch(() => {
      setPlan(before);
      Alert.alert('Could not save', 'Check your internet connection and try again.');
    });
  };

  const swap = (day: number) => {
    if (swapping !== null) return;
    Alert.alert(`Swap ${planDayLabel(plan, day)}'s dinner?`, 'We will pick something else for that day.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Swap',
        onPress: () => {
          setSwapping(day);
          swapPlanDay(plan.id, day)
            .then(setPlan)
            .catch((err: Error) => {
              if (err instanceof LimitReachedError) router.push('/limit');
              else Alert.alert('Could not swap', err.message);
            })
            .finally(() => setSwapping(null));
        },
      },
    ]);
  };

  return (
    <Screen
      header={header}
      gap={8}
      footer={<Button label="Plan a new week" variant="link" onPress={() => setStarting(true)} />}>
      {plan.dinners.map((dinner, i) => {
        const done = plan.done.includes(i);
        const label = planDayLabel(plan, i);
        return (
          <View key={`${i}-${dinner.name}`} style={[styles.day, box]}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done }}
              accessibilityLabel={`${label} done`}
              hitSlop={8}
              onPress={() => toggleDone(i)}
              style={[
                styles.tick,
                { borderColor: done ? theme.green : theme.line2 },
                done && { backgroundColor: theme.green },
              ]}>
              {done ? <Icon name="check" color={theme.surface} size={14} /> : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${dinner.name}. Open recipe`}
              disabled={swapping === i}
              onPress={() => {
                setChosenDinner(dinner);
                setCookingFromPlan(plan.id, i, dinner);
                router.push('/cooking');
              }}
              style={({ pressed }) => [styles.dayText, pressed && styles.pressed]}>
              <ThemedText type="caption" color="ink2" style={styles.dayName}>
                {label}
              </ThemedText>
              <ThemedText
                style={[styles.dish, done && styles.bought]}
                color={done ? 'ink3' : 'ink'}
                numberOfLines={2}>
                {swapping === i ? 'Finding another dinner…' : dinner.name}
              </ThemedText>
              <ThemedText
                type="caption"
                color="ink3"
                accessibilityLabel={[dinner.cuisine, effortLabel(dinner.effort), spiceLabel(dinner.spice), `${dinner.minutes} minutes`]
                  .filter(Boolean)
                  .join(', ')}>
                {[dinner.cuisine, effortText(dinner.effort), spiceText(dinner.spice), `${dinner.minutes} min`].filter(Boolean).join(' · ')}
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Swap ${label}'s dinner for something else`}
              disabled={swapping !== null}
              onPress={() => swap(i)}
              style={[styles.swap, { borderColor: theme.line3 }]}>
              {swapping === i ? (
                <ActivityIndicator color={theme.ink2} />
              ) : (
                <Icon name="again" color={theme.ink2} size={18} />
              )}
            </Pressable>
          </View>
        );
      })}

      <ThemedText type="overline" color="ink2" style={styles.shoppingTitle}>
        SHOPPING LIST
      </ThemedText>
      {plan.shopping.length === 0 ? (
        <ThemedText color="ink2">Nothing to buy this week.</ThemedText>
      ) : (
        plan.shopping.map((item, index) => {
          const bought = plan.checked.includes(item);
          return (
            <Pressable
              key={`${index}-${item}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: bought }}
              accessibilityLabel={item}
              onPress={() => toggle(item)}
              style={[styles.item, box]}>
              <View
                style={[
                  styles.tick,
                  { borderColor: bought ? theme.green : theme.line2 },
                  bought && { backgroundColor: theme.green },
                ]}>
                {bought ? <Icon name="check" color={theme.surface} size={14} /> : null}
              </View>
              <ThemedText color={bought ? 'ink3' : 'ink'} style={bought && styles.bought}>
                {item}
              </ThemedText>
            </Pressable>
          );
        })
      )}
    </Screen>
  );
}

/** Free and trial users: a faded preview, locked. */
function LockedPlanner() {
  const theme = useTheme();
  const box = { backgroundColor: theme.surface, borderColor: theme.line };

  return (
    <Screen
      header={<ScreenHeader title="Weekly planner" />}
      footer={
        <View style={[styles.lockCard, { backgroundColor: theme.surface }]}>
          <View style={styles.lockTitle}>
            <Icon name="lock" color={theme.accent} size={20} />
            <ThemedText type="brand" style={styles.lockHeading}>
              Plan the whole week
            </ThemedText>
          </View>
          <ThemedText color="body" style={styles.lockText}>
            Snap once, get five dinners that use up what you have, plus one shopping list.
          </ThemedText>
          <Button label="Unlock with Premium" onPress={() => router.push('/limit')} />
        </View>
      }>
      {/* Faded preview of what Premium users will see. */}
      <View
        style={styles.preview}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {placeholderWeek.map((d) => (
          <View key={d.day} style={[styles.day, box]}>
            <ThemedText type="caption" color="ink2" style={styles.dayName}>
              {d.day}
            </ThemedText>
            <ThemedText style={styles.dish}>{d.dish}</ThemedText>
          </View>
        ))}
        <View style={[styles.shopping, box]}>
          <ThemedText type="overline" color="ink2">
            SHOPPING LIST
          </ThemedText>
          <ThemedText type="small">Rice · Spinach · Feta · Tortillas · Ginger</ThemedText>
        </View>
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
  },
  center: {
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  dayText: {
    flex: 1,
    paddingVertical: 10,
    gap: 2,
  },
  dayChoices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  swap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shoppingTitle: {
    marginTop: 18,
  },
  item: {
    minHeight: 52,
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
  preview: {
    gap: 8,
    opacity: 0.45,
  },
  day: {
    minHeight: 56,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  dayName: {
    width: 36,
    fontWeight: 700,
  },
  dish: {
    fontSize: 16,
  },
  shopping: {
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 6,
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
  lockText: {
    fontSize: 16,
    lineHeight: 23,
  },
});
