import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { placeholderWeek } from '@/data/placeholder';
import { useTheme } from '@/hooks/use-theme';
import { getAllowance } from '@/lib/allowance';
import { setChosenDinner } from '@/lib/dinner';
import { getLatestPlan, planDayLabel, saveChecked, type MealPlan } from '@/lib/plan';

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

const planNewWeek = () => router.push({ pathname: '/capture', params: { for: 'week' } });

function PremiumPlanner({ state, setPlan }: { state: State; setPlan: (plan: MealPlan) => void }) {
  const theme = useTheme();
  const box = { backgroundColor: theme.surface, borderColor: theme.line };
  const header = <ScreenHeader title="Weekly planner" />;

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
  if (!plan) {
    return (
      <Screen
        header={header}
        footer={
          <Button
            label="Plan my week"
            icon={<Icon name="camera" color={theme.onAccent} size={22} />}
            onPress={planNewWeek}
          />
        }>
        <ThemedText type="headline">Plan the whole week</ThemedText>
        <ThemedText color="body" style={styles.lockText}>
          Snap your fridge once. We&apos;ll plan five dinners that use up what you have, plus one
          shopping list.
        </ThemedText>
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

  return (
    <Screen
      header={header}
      gap={8}
      footer={<Button label="Plan a new week" variant="link" onPress={planNewWeek} />}>
      {plan.dinners.map((dinner, i) => (
        <Pressable
          key={`${i}-${dinner.name}`}
          accessibilityRole="button"
          accessibilityLabel={`${planDayLabel(plan, i)}: ${dinner.name}, ${dinner.minutes} minutes. Open recipe`}
          onPress={() => {
            setChosenDinner(dinner);
            router.push('/cooking');
          }}
          style={({ pressed }) => [styles.day, box, pressed && styles.pressed]}>
          <ThemedText type="caption" color="ink2" style={styles.dayName}>
            {planDayLabel(plan, i)}
          </ThemedText>
          <View style={styles.dayText}>
            <ThemedText style={styles.dish} numberOfLines={2}>
              {dinner.name}
            </ThemedText>
            <ThemedText type="caption" color="ink3">
              {dinner.minutes} min
            </ThemedText>
          </View>
        </Pressable>
      ))}

      <ThemedText type="overline" color="ink2" style={styles.shoppingTitle}>
        SHOPPING LIST
      </ThemedText>
      {plan.shopping.length === 0 ? (
        <ThemedText color="ink2">Nothing to buy this week.</ThemedText>
      ) : (
        plan.shopping.map((item) => {
          const done = plan.checked.includes(item);
          return (
            <Pressable
              key={item}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done }}
              accessibilityLabel={item}
              onPress={() => toggle(item)}
              style={[styles.item, box]}>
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
