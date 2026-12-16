import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { FoodLoader } from '@/components/food-loader';
import { Button } from '@/components/button';
import { Chip, Segmented } from '@/components/chip';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, goBack } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { ALL_CUISINES, MAX_CUISINES, POPULAR_CUISINES } from '@/constants/cuisines';
import { PRIVACY_URL, SUPPORT_URL, TERMS_URL } from '@/constants/links';
import { useTheme } from '@/hooks/use-theme';
import { deleteAccount } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { listFamily } from '@/lib/family';
import { DEFAULT_PROFILE, loadProfile, parseList, saveProfile, type Profile } from '@/lib/profile';
import { supabase } from '@/lib/supabase';

const TIMES = ['15 min', '30 min', '45 min', '60 min'] as const;
const SPICE = ['Mild', 'Medium', 'Hot'] as const;
const UNITS = ['Metric (g, °C)', 'US (cups, °F)'] as const;
const MAX_MATCHES = 12;
const MOOD_STEPS = 5;

/** What each step of the comfort–adventurous scale means (matches suggest-dinner). */
const MOOD_TEXT = [
  'Only familiar family favourites, like pasta, stews and meatballs.',
  'Mostly familiar dishes, with small twists now and then.',
  'A mix of familiar dinners and something new.',
  'Happy to try new dishes and flavours.',
  'Bold, new flavours and cuisines you may never have tried.',
];

/** Short help for a setting, opened from the ⓘ next to its name. */
const HELP = {
  time: [
    'Weeknight cooking time',
    'The most time you want to spend on dinner on a normal weeknight, from start to table. Every dinner we suggest fits in this time.',
  ],
  spice: [
    'Spice level',
    'How much chilli heat your family likes. Mild means no chilli heat at all. Hot means properly spicy dishes are welcome.',
  ],
  mood: [
    'Comfort food or adventurous?',
    'How new you want dinners to be.\n\nComfort: familiar family favourites, like pasta, stews and meatballs.\n\nAdventurous: new flavours and cuisines your family may not have tried yet.\n\nThe steps in between mix the two.',
  ],
} as const;

/** A setting's name with an ⓘ button that explains it. */
function InfoLabel({ topic }: { topic: keyof typeof HELP }) {
  const theme = useTheme();
  const [title, text] = HELP[topic];
  return (
    <View style={styles.infoLabel}>
      <ThemedText type="label">{title}</ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`What does ${title} mean?`}
        hitSlop={12}
        onPress={() => Alert.alert(title, text)}>
        <Icon name="info" color={theme.ink3} size={18} />
      </Pressable>
    </View>
  );
}

const timeLabel = (m: number) => `${m} min`;
const spiceLabel = (s: Profile['spiceLevel']) => s[0].toUpperCase() + s.slice(1);
const unitsLabel = (u: Profile['units']) => (u === 'us' ? UNITS[1] : UNITS[0]);
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function errorText(e: unknown) {
  const msg = (e as { message?: string }).message ?? String(e);
  if (/units/.test(msg) && /(does not exist|could not find)/i.test(msg)) {
    return 'The measurements setting is missing in the database. Run supabase/migrations/20261219000000_add_recipe_units.sql in the Supabase SQL Editor.';
  }
  if (/profiles/.test(msg) && /(does not exist|could not find)/i.test(msg)) {
    return 'The profiles table is missing. Run the SQL from supabase/migrations in the Supabase SQL Editor.';
  }
  return msg;
}

export default function ProfileScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const userId = session?.user.id;
  const d = DEFAULT_PROFILE;

  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  // Kept only so saving doesn't change it. How many to cook for now comes from the
  // family members switched on for tonight.
  const [people, setPeople] = useState(d.householdSize);
  const [familyCount, setFamilyCount] = useState<number | null>(null);
  const [avoid, setAvoid] = useState(d.pickyEaters);
  const [allergies, setAllergies] = useState('');
  const [time, setTime] = useState<string>(timeLabel(d.weeknightMinutes));
  const [spice, setSpice] = useState<string>(spiceLabel(d.spiceLevel));
  const [cuisines, setCuisines] = useState(d.favoriteCuisines);
  const [mood, setMood] = useState(d.adventurousness);
  const [units, setUnits] = useState<string>(unitsLabel(d.units));
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Apple requires in-app account deletion. Two clear steps, so it can't happen by accident.
  const confirmDelete = () => {
    if (!userId) return;
    Alert.alert(
      'Delete your account?',
      'This deletes your household settings, family, past dinners, plans and photos for good. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              // Signs out when done, which takes the app back to the sign-in screen.
              await deleteAccount(userId);
            } catch (e) {
              setDeleting(false);
              Alert.alert('Could not delete your account', (e as Error).message);
            }
          },
        },
      ],
    );
  };

  useEffect(() => {
    if (!userId) return;
    loadProfile(userId)
      .then((p) => {
        setPeople(p.householdSize);
        setAvoid(p.pickyEaters);
        setAllergies(p.allergies.join(', '));
        setTime(timeLabel(p.weeknightMinutes));
        setSpice(spiceLabel(p.spiceLevel));
        setCuisines(p.favoriteCuisines);
        setMood(p.adventurousness);
        setUnits(unitsLabel(p.units));
      })
      .catch((e) => Alert.alert('Could not load your profile', errorText(e)))
      .finally(() => setLoaded(true));
  }, [userId]);

  // Refresh the family count whenever this screen shows (e.g. after editing the family).
  useFocusEffect(
    useCallback(() => {
      let active = true;
      listFamily()
        .then((list) => active && setFamilyCount(list.length))
        .catch(() => active && setFamilyCount(null));
      return () => {
        active = false;
      };
    }, []),
  );

  const save = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      await saveProfile(userId, {
        householdSize: people,
        pickyEaters: avoid,
        allergies: parseList(allergies),
        weeknightMinutes: parseInt(time, 10) as Profile['weeknightMinutes'],
        spiceLevel: spice.toLowerCase() as Profile['spiceLevel'],
        favoriteCuisines: cuisines,
        adventurousness: mood,
        units: units === UNITS[1] ? 'us' : 'metric',
      });
      goBack();
    } catch (e) {
      Alert.alert('Could not save', errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const toggleCuisine = (c: string) => {
    if (!cuisines.includes(c) && cuisines.length >= MAX_CUISINES) {
      Alert.alert(`Up to ${MAX_CUISINES} cuisines`, 'Tap one you picked to remove it first.');
      return;
    }
    setCuisines((list) => (list.includes(c) ? list.filter((x) => x !== c) : [...list, c]));
    setSearch('');
  };

  // No search: your picks first, then the popular ones. Searching: anything that matches,
  // plus "Add …" for a cuisine that isn't on the list.
  const query = search.trim();
  const shownCuisines = query
    ? [...new Set([...cuisines, ...ALL_CUISINES])]
        .filter((c) => c.toLowerCase().includes(query.toLowerCase()))
        .slice(0, MAX_MATCHES)
    : [...new Set([...cuisines, ...POPULAR_CUISINES])];
  const canAddCustom =
    query.length > 1 && ![...cuisines, ...ALL_CUISINES].some((c) => sameName(c, query));

  const input = [styles.input, { color: theme.ink2 }];
  const divider = { borderBottomWidth: 1, borderBottomColor: theme.divider };

  if (!loaded) {
    return (
      <Screen header={<ScreenHeader title="Your household" />}>
        <FoodLoader size="small" style={styles.loading} />
      </Screen>
    );
  }

  return (
    <Screen
      header={<ScreenHeader title="Your household" subtitle="Set once. Every dinner fits it." />}
      footer={
        <Button
          variant="strong"
          label={saving ? 'Saving…' : 'Save'}
          onPress={save}
          disabled={saving}
        />
      }>
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.line }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/family')}
          style={[styles.cardRow, divider]}>
          <View>
            <ThemedText style={styles.rowLabel}>Family members</ThemedText>
            {familyCount ? (
              <ThemedText type="caption" color="ink2">
                {familyCount === 1 ? '1 person' : `${familyCount} people`}
              </ThemedText>
            ) : null}
          </View>
          <ThemedText type="small" color="green" style={styles.link}>
            {familyCount ? 'Edit ›' : 'Add people ›'}
          </ThemedText>
        </Pressable>
        <View style={[styles.field, divider]}>
          <ThemedText style={styles.rowLabel} nativeID="avoid-label">
            Picky eaters / avoid
          </ThemedText>
          <TextInput
            accessibilityLabelledBy="avoid-label"
            accessibilityLabel="Picky eaters / avoid"
            value={avoid}
            onChangeText={setAvoid}
            style={input}
          />
        </View>
        <View style={styles.field}>
          <ThemedText style={styles.rowLabel} nativeID="allergy-label">
            Allergies
          </ThemedText>
          <TextInput
            accessibilityLabelledBy="allergy-label"
            accessibilityLabel="Allergies"
            value={allergies}
            onChangeText={setAllergies}
            placeholder="e.g. nuts, shellfish (comma-separated)"
            placeholderTextColor={theme.ink3}
            style={input}
          />
          <ThemedText type="caption" color="alertText">
            Never in any dinner we suggest.
          </ThemedText>
        </View>
      </View>

      <View style={styles.group}>
        <InfoLabel topic="time" />
        <Segmented options={TIMES} value={time} onChange={setTime} />
      </View>

      <View style={styles.group}>
        <InfoLabel topic="spice" />
        <Segmented options={SPICE} value={spice} onChange={setSpice} tone="accent" />
      </View>

      <View style={styles.group}>
        <ThemedText type="label">Favorite cuisines</ThemedText>
        <TextInput
          accessibilityLabel="Search cuisines"
          value={search}
          onChangeText={setSearch}
          placeholder="Search more, e.g. Thai, Greek, Korean"
          placeholderTextColor={theme.ink3}
          autoCorrect={false}
          returnKeyType="done"
          style={[
            styles.search,
            { color: theme.ink, backgroundColor: theme.surface, borderColor: theme.line3 },
          ]}
        />
        <View style={styles.chips}>
          {shownCuisines.map((c) => (
            <Chip
              key={c}
              label={c}
              selected={cuisines.includes(c)}
              onPress={() => toggleCuisine(c)}
            />
          ))}
          {canAddCustom ? (
            <Chip
              label={`+ Add "${query}"`}
              selected={false}
              onPress={() => toggleCuisine(query[0].toUpperCase() + query.slice(1))}
            />
          ) : null}
        </View>
        {query && !shownCuisines.length && !canAddCustom ? (
          <ThemedText type="caption" color="ink2">
            Nothing found.
          </ThemedText>
        ) : null}
      </View>

      <View style={styles.group}>
        <ThemedText type="label">Recipe measurements</ThemedText>
        <Segmented options={UNITS} value={units} onChange={setUnits} />
      </View>

      <View style={styles.group}>
        <InfoLabel topic="mood" />
        {/* A tap-to-pick scale instead of a drag slider: no extra package needed. */}
        <View
          style={styles.scale}
          accessibilityRole="adjustable"
          accessibilityValue={{ min: 0, max: MOOD_STEPS - 1, now: mood }}>
          <View style={[styles.track, { backgroundColor: theme.line3 }]} />
          {Array.from({ length: MOOD_STEPS }, (_, i) => (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={`Level ${i + 1} of ${MOOD_STEPS}: ${MOOD_TEXT[i]}`}
              onPress={() => setMood(i)}
              style={styles.dotHit}>
              <View
                style={[
                  styles.dot,
                  i === mood
                    ? { backgroundColor: theme.green, width: 26, height: 26, borderRadius: 13 }
                    : { backgroundColor: theme.surface, borderColor: theme.line3, borderWidth: 2 },
                ]}
              />
            </Pressable>
          ))}
        </View>
        <View style={styles.scaleLabels}>
          <ThemedText type="caption" color="ink2">
            Comfort
          </ThemedText>
          <ThemedText type="caption" color="ink2">
            Adventurous
          </ThemedText>
        </View>
        <ThemedText type="small" color="body" accessibilityLiveRegion="polite">
          {MOOD_TEXT[mood] ?? ''}
        </ThemedText>
      </View>

      <View style={styles.account}>
        <ThemedText type="caption" color="ink3">
          Signed in as {session?.user.email ?? 'Apple ID'}
        </ThemedText>
        <Button label="Sign out" variant="link" onPress={() => supabase.auth.signOut()} />
        <Button
          label={deleting ? 'Deleting…' : 'Delete account'}
          variant="link"
          disabled={deleting}
          onPress={confirmDelete}
        />
        <View style={styles.legal}>
          <Button label="Help" variant="link" onPress={() => Linking.openURL(SUPPORT_URL)} />
          <Button label="Privacy" variant="link" onPress={() => Linking.openURL(PRIVACY_URL)} />
          <Button label="Terms" variant="link" onPress={() => Linking.openURL(TERMS_URL)} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 48 },
  account: { alignItems: 'center', marginTop: 8 },
  legal: { flexDirection: 'row', gap: 8 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  cardRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowLabel: {
    fontSize: 16,
  },
  link: {
    fontWeight: 500,
  },
  field: {
    paddingVertical: 10,
    gap: 4,
  },
  input: {
    fontSize: 15,
    padding: 0,
  },
  group: {
    gap: 8,
  },
  search: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  scale: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  track: {
    position: 'absolute',
    left: 22,
    right: 22,
    height: 4,
    borderRadius: 2,
  },
  dotHit: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  infoLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scaleLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
