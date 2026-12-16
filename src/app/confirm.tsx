import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { FoodLoader } from '@/components/food-loader';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { effortForServer, TodayPreferences, type TodayChoice } from '@/components/today-preferences';
import { useTheme } from '@/hooks/use-theme';
import { LimitReachedError } from '@/lib/allowance';
import { useAuth } from '@/lib/auth';
import { listFamily } from '@/lib/family';
import { detectIngredients, type Ingredient } from '@/lib/ingredients';
import { getLastList, saveLastList } from '@/lib/last-list';
import { loadProfile } from '@/lib/profile';

export default function ConfirmScreen() {
  const theme = useTheme();
  // Storage paths of the photos the Capture screen just uploaded, comma-separated.
  // "week" when the photos are for the Weekly planner (Premium).
  // "resume": opened with "Continue with your last list" on the Capture screen.
  const { photos, for: planFor, resume } = useLocalSearchParams<{ photos?: string; for?: string; resume?: string }>();
  const forWeek = planFor === 'week';
  const { session } = useAuth();
  const userId = session?.user.id;
  const [items, setItems] = useState<Ingredient[]>(() =>
    resume && userId ? (getLastList(userId) ?? []) : [],
  );
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>(photos ? 'loading' : 'done');
  const [errorText, setErrorText] = useState('');
  const [attempt, setAttempt] = useState(0);

  // Keep the list (with edits and ★) on the phone, so going back by mistake doesn't lose it.
  // Skip the first render: an empty screen shouldn't wipe out the last list.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (userId) saveLastList(userId, items);
  }, [items, userId]);

  // Today's preferences (time, cuisine, comfort vs adventurous): start at the Household
  // settings, and can be changed for this dinner only.
  const [today, setToday] = useState<TodayChoice>({ time: '30 min', cuisines: [], mood: 1, eating: [], guests: 0, effort: 'Any' });
  // Family members, so "Who's eating today?" can list them. Picked = their "eating tonight" switch.
  const [family, setFamily] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (!userId || forWeek) return;
    loadProfile(userId)
      .then((p) =>
        // Cuisine starts at "Any": the Household favourites still guide Claude gently, and a
        // cuisine picked here is a must for tonight (so picking Mediterranean really gives Mediterranean).
        setToday((t) => ({ ...t, time: `${p.weeknightMinutes} min`, mood: p.adventurousness })),
      )
      .catch(() => {}); // Keep the defaults if the profile can't be read.
    listFamily()
      .then((members) => {
        setFamily(members);
        const eating = members.filter((m) => m.eatingTonight).map((m) => m.id);
        // Nobody switched on? Start with everyone.
        setToday((t) => ({ ...t, eating: eating.length ? eating : members.map((m) => m.id) }));
      })
      .catch(() => {}); // No family list: the server uses the saved switches.
  }, [userId, forWeek]);

  // Ask the server (and Claude) what food is in the photos.
  useEffect(() => {
    if (!photos) return;
    let active = true;
    detectIngredients(photos.split(','))
      .then((found) => {
        if (!active) return;
        setItems((list) => {
          // Several photos can show the same food: keep each name once.
          const seen = new Set(list.map((i) => i.name.toLowerCase()));
          const fresh = found.filter((i) => {
            const key = i.name.trim().toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return [...list, ...fresh];
        });
        setStatus('done');
      })
      .catch((err: Error) => {
        if (!active) return;
        if (err instanceof LimitReachedError) {
          router.replace('/limit');
          return;
        }
        setErrorText(err.message);
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [photos, attempt]);

  const remove = (name: string) => setItems((list) => list.filter((i) => i.name !== name));
  // Tap an ingredient to make sure tonight's dinner (or the week) uses it.
  const toggleMust = (name: string) =>
    setItems((list) => list.map((i) => (i.name === name ? { ...i, must: !i.must } : i)));

  /** The list with whatever is typed in the box added to it ("rice, garlic" → two items). */
  const withDraft = (): Ingredient[] => {
    const seen = new Set(items.map((i) => i.name.toLowerCase()));
    const names = draft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
    // New items go to the top, right under the box, so they stay in view while typing.
    return [...names.map((name) => ({ name, qty: '' })), ...items];
  };

  const add = () => {
    setItems(withDraft());
    setDraft('');
  };

  // Anything still typed in the box counts too, so nothing gets lost.
  const next = () => {
    const list = withDraft();
    setItems(list);
    setDraft('');
    router.push({
      pathname: forWeek ? '/plan-week' : '/suggestion',
      params: forWeek
        ? { ingredients: JSON.stringify(list) }
        : {
            ingredients: JSON.stringify(list),
            today: JSON.stringify({
              minutes: parseInt(today.time, 10),
              cuisines: today.cuisines,
              adventure: today.mood,
              ...effortForServer(today.effort),
              // Only when the family list loaded; otherwise the server uses the saved switches.
              ...(family.length ? { eating: today.eating } : {}),
              guests: today.guests,
            }),
          },
    });
  };
  const hasDraft = draft.trim().length > 0;

  return (
    <Screen
      header={
        <ScreenHeader title={photos ? "Here's what we found" : resume ? 'Your last list' : 'What do you have?'} />
      }
      gap={8}
      footer={
        <Button
          label={forWeek ? 'Plan my week' : 'Decide dinner'}
          onPress={next}
          disabled={(items.length === 0 && !hasDraft) || status === 'loading'}
        />
      }>
      {status === 'loading' ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <FoodLoader />
          <ThemedText color="ink2">Looking at your photos…</ThemedText>
        </View>
      ) : status === 'error' ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ThemedText color="ink2" style={styles.center}>
            {errorText}
          </ThemedText>
          <Button label="Try again" variant="link" onPress={() => {
              setStatus('loading');
              setAttempt((n) => n + 1);
            }} />
        </View>
      ) : (
        <ThemedText color="ink2" style={styles.intro}>
          {!photos && !items.length
            ? 'Type what you have, then tap + Add.'
            : items.length
              ? 'Tap ☆ on anything you want to use for sure. Tap ✕ to remove.'
              : 'We could not spot any food. Type what you have below.'}
        </ThemedText>
      )}

      <ThemedText type="caption" color="ink2" style={styles.addLabel} nativeID="add-label">
        {photos ? 'Add something we missed' : 'Add an ingredient'}
      </ThemedText>
      <View style={[styles.addRow, styles.addRowSpacing]}>
        <TextInput
          accessibilityLabelledBy="add-label"
          accessibilityLabel="Add something we missed"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          submitBehavior="submit"
          returnKeyType="done"
          placeholder="e.g. rice, garlic"
          placeholderTextColor={theme.ink3}
          style={[styles.input, { borderColor: theme.dashed, color: theme.ink }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add to the list"
          accessibilityState={{ disabled: !hasDraft }}
          disabled={!hasDraft}
          onPress={add}
          style={[
            styles.addButton,
            { backgroundColor: theme.green, opacity: hasDraft ? 1 : 0.4 },
          ]}>
          <ThemedText style={[styles.addText, { color: theme.onStrong }]}>+ Add</ThemedText>
        </Pressable>
      </View>

      {items.map((item, index) => (
        <View
          key={`${index}-${item.name}`}
          style={[
            styles.row,
            item.must
              ? { backgroundColor: theme.chip, borderColor: theme.green, borderWidth: 2 }
              : { backgroundColor: theme.surface, borderColor: theme.line },
          ]}>
          {/* ☆ on the left: tap to make sure the dinner uses it (fills in ★). */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.must ? `${item.name} will be used for sure` : `Use ${item.name} for sure`}
            accessibilityState={{ selected: !!item.must }}
            onPress={() => toggleMust(item.name)}
            style={styles.star}>
            <Icon
              name={item.must ? 'starFilled' : 'star'}
              color={item.must ? theme.green : theme.ink3}
              size={22}
            />
          </Pressable>
          {/* Name, amount and MAYBE wrap onto a second line when long; the ✕ keeps its place. */}
          <Pressable
            accessible={false}
            onPress={() => toggleMust(item.name)}
            style={styles.text}>
            <ThemedText style={styles.name}>{item.name}</ThemedText>
            {item.qty ? (
              <ThemedText type="caption" color="ink3">
                {item.qty}
              </ThemedText>
            ) : null}
            {item.maybe ? (
              <ThemedText
                type="caption"
                color="maybeText"
                style={[styles.maybe, { backgroundColor: theme.maybeBg }]}>
                MAYBE
              </ThemedText>
            ) : null}
            {item.must ? (
              <ThemedText type="caption" color="chipText" style={styles.must}>
                MUST USE
              </ThemedText>
            ) : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item.name}`}
            onPress={() => remove(item.name)}
            style={styles.remove}>
            <Icon name="close" color={theme.ink3} size={16} />
          </Pressable>
        </View>
      ))}

      {forWeek ? null : <TodayPreferences value={today} onChange={setToday} family={family} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 32,
  },
  center: {
    textAlign: 'center',
  },
  intro: {
    marginBottom: 10,
  },
  row: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    paddingLeft: 4,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  text: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
    paddingVertical: 8,
  },
  must: {
    fontSize: 12,
    fontWeight: 700,
  },
  name: {
    fontWeight: 500,
    flexShrink: 1,
  },
  maybe: {
    fontSize: 12,
    fontWeight: 700,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  star: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  remove: {
    flexShrink: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addLabel: {
    marginTop: 2,
  },
  addRowSpacing: {
    marginBottom: 10,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addButton: {
    height: 50,
    paddingHorizontal: 18,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: {
    fontSize: 16,
    fontWeight: 700,
  },
  input: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingHorizontal: 16,
    fontSize: 16,
  },
});
