import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { LimitReachedError } from '@/lib/allowance';
import { detectIngredients, type Ingredient } from '@/lib/ingredients';

export default function ConfirmScreen() {
  const theme = useTheme();
  // Storage paths of the photos the Capture screen just uploaded, comma-separated.
  // "week" when the photos are for the Weekly planner (Premium).
  const { photos, for: planFor } = useLocalSearchParams<{ photos?: string; for?: string }>();
  const forWeek = planFor === 'week';
  const [items, setItems] = useState<Ingredient[]>([]);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>(photos ? 'loading' : 'done');
  const [errorText, setErrorText] = useState('');
  const [attempt, setAttempt] = useState(0);

  // Ask the server (and Claude) what food is in the photos.
  useEffect(() => {
    if (!photos) return;
    let active = true;
    detectIngredients(photos.split(','))
      .then((found) => {
        if (!active) return;
        setItems((list) => {
          const seen = new Set(list.map((i) => i.name.toLowerCase()));
          return [...list, ...found.filter((i) => !seen.has(i.name.toLowerCase()))];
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

  const add = () => {
    const names = draft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !items.some((i) => i.name.toLowerCase() === s.toLowerCase()));
    if (names.length) setItems((list) => [...list, ...names.map((name) => ({ name, qty: '' }))]);
    setDraft('');
  };

  return (
    <Screen
      header={<ScreenHeader title="Here's what we found" />}
      gap={8}
      footer={
        <Button
          label={forWeek ? 'Plan my week' : 'Decide dinner'}
          onPress={() =>
            router.push({
              pathname: forWeek ? '/plan-week' : '/suggestion',
              params: { ingredients: JSON.stringify(items) },
            })
          }
          disabled={items.length === 0 || status === 'loading'}
        />
      }>
      {status === 'loading' ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={theme.ink2} size="large" />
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
          {items.length || !photos
            ? 'Remove anything wrong, add what we missed.'
            : 'We could not spot any food. Type what you have below.'}
        </ThemedText>
      )}

      {items.map((item) => (
        <View
          key={item.name}
          style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.line }]}>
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item.name}`}
            onPress={() => remove(item.name)}
            style={styles.remove}>
            <Icon name="close" color={theme.ink3} size={16} />
          </Pressable>
        </View>
      ))}

      <ThemedText type="caption" color="ink2" style={styles.addLabel} nativeID="add-label">
        Add something we missed
      </ThemedText>
      <TextInput
        accessibilityLabelledBy="add-label"
        accessibilityLabel="Add something we missed"
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={add}
        returnKeyType="done"
        placeholder="e.g. rice, garlic"
        placeholderTextColor={theme.ink3}
        style={[styles.input, { borderColor: theme.dashed, color: theme.ink }]}
      />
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
    paddingLeft: 16,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  name: {
    fontWeight: 500,
  },
  maybe: {
    fontSize: 12,
    fontWeight: 700,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  remove: {
    marginLeft: 'auto',
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addLabel: {
    marginTop: 10,
  },
  input: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingHorizontal: 16,
    fontSize: 16,
  },
});
