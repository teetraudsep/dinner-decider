import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Chip, Segmented } from '@/components/chip';
import { ThemedText } from '@/components/themed-text';
import { ALL_CUISINES, POPULAR_CUISINES } from '@/constants/cuisines';
import { useTheme } from '@/hooks/use-theme';
import { FESTIVE_STYLES, festiveNow } from '@/lib/festive';

export const TIMES = ['15 min', '30 min', '45 min', '60 min'] as const;
/** "How easy today?": the hardest dinner allowed. "Any" sends nothing. */
export const EFFORTS = ['Easy', 'Medium', 'Any'] as const;
const EFFORT_SUMMARY: Record<string, string> = { Easy: 'Easy to make', Medium: 'Easy or medium', Any: '' };
const MOODS = ['Comfort food', 'Mostly comfort', 'A bit of both', 'Adventurous', 'Very adventurous'];
const MAX_MATCHES = 12;

export type TodayChoice = {
  /** e.g. "30 min" */
  time: string;
  /** Empty = any cuisine. */
  cuisines: string[];
  /** 0 = comfort food … 4 = very adventurous */
  mood: number;
  /** "Easy", "Medium" (easy or medium) or "Any". */
  effort: (typeof EFFORTS)[number];
  /** Ids of the family members eating today. Starts from their "eating tonight" switch. */
  eating: string[];
  /** Extra people tonight (adult portions), on top of the family members picked. */
  guests: number;
};

const MAX_GUESTS = 10;

type Props = {
  value: TodayChoice;
  onChange: (value: TodayChoice) => void;
  /** Everyone in the family. Empty = no family added yet, so no "Who's eating" question. */
  family: { id: string; name: string }[];
};

/** What to send the server for the effort choice: nothing for "Any". */
export function effortForServer(effort: TodayChoice['effort']): { effort?: 'Easy' | 'Medium' } {
  return effort === 'Any' ? {} : { effort };
}

/**
 * "Today's preferences" on the Confirm screen: who's eating, time, how easy, cuisine and
 * comfort vs adventurous for tonight's dinner only. Starts from the Household settings.
 * Folded into one summary line until tapped, to keep the screen short.
 */
export function TodayPreferences({ value, onChange, family }: Props) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { time, cuisines, mood, eating, guests, effort } = value;
  // Christmas, Easter, Midsummer or New Year when one is coming up. Only a hint: never picked for you.
  const [festive] = useState(() => festiveNow());
  const festiveOn = festive ? cuisines.includes(festive.style) : false;

  const cuisineText = cuisines.length ? cuisines.slice(0, 2).join(', ') + (cuisines.length > 2 ? '…' : '') : 'Any cuisine';
  const present = family.filter((m) => eating.includes(m.id));
  const guestText = guests ? `${guests} guest${guests === 1 ? '' : 's'}` : '';
  const familyText = family.length ? (present.length === family.length ? 'Everyone' : present.map((m) => m.name).join(', ')) : '';
  const peopleText = [familyText, guestText].filter(Boolean).join(' + ');
  const summary = [peopleText || null, time, EFFORT_SUMMARY[effort] || null, cuisineText, MOODS[mood] ?? MOODS[1]]
    .filter(Boolean)
    .join(' · ');

  // Tap a name to say they're (not) eating today. At least one person stays picked.
  const togglePerson = (id: string) => {
    if (eating.includes(id)) {
      if (present.length > 1) onChange({ ...value, eating: eating.filter((x) => x !== id) });
    } else {
      onChange({ ...value, eating: [...eating, id] });
    }
  };

  const toggleCuisine = (c: string) => {
    onChange({ ...value, cuisines: cuisines.includes(c) ? cuisines.filter((x) => x !== c) : [...cuisines, c] });
    setSearch('');
  };

  // Tapping the hint makes tonight a festive dinner (instead of the usual cuisines). Tap again to undo.
  const toggleFestive = () => {
    if (!festive) return;
    onChange({ ...value, cuisines: festiveOn ? cuisines.filter((c) => c !== festive.style) : [festive.style] });
  };

  const query = search.trim().toLowerCase();
  const shown = query
    ? [...new Set([...cuisines, ...ALL_CUISINES, ...FESTIVE_STYLES.map((f) => f.style)])].filter((c) => c.toLowerCase().includes(query)).slice(0, MAX_MATCHES)
    : [...new Set([...cuisines, ...POPULAR_CUISINES])];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.line }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Today's preferences: ${summary}`}
        onPress={() => setOpen((o) => !o)}
        style={styles.head}>
        <View style={styles.headText}>
          <ThemedText type="label">Today&apos;s preferences</ThemedText>
          <ThemedText type="caption" color="ink2">
            {summary}
          </ThemedText>
        </View>
        <ThemedText type="small" color="green" style={styles.link}>
          {open ? 'Done' : 'Change ›'}
        </ThemedText>
      </Pressable>

      {festive ? (
        <View style={styles.festive}>
          <Chip
            label={`${festive.emoji} ${festiveOn ? festive.hint.replace('?', '') : festive.hint}`}
            selected={festiveOn}
            onPress={toggleFestive}
          />
        </View>
      ) : null}

      {open ? (
        <View style={styles.body}>
          <View style={styles.group}>
            <ThemedText type="label">Who&apos;s eating today?</ThemedText>
            {family.length ? (
              <View style={styles.chips}>
                {family.map((m) => (
                  <Chip key={m.id} label={m.name} selected={eating.includes(m.id)} onPress={() => togglePerson(m.id)} />
                ))}
              </View>
            ) : null}
            <View style={styles.guests}>
              <ThemedText type="small" style={styles.guestsLabel}>
                Guests
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="One guest less"
                disabled={guests <= 0}
                onPress={() => onChange({ ...value, guests: Math.max(0, guests - 1) })}
                style={[styles.step, { borderColor: theme.line3 }, guests <= 0 && styles.stepOff]}>
                <ThemedText type="label">−</ThemedText>
              </Pressable>
              <ThemedText type="label" style={styles.guestsCount} accessibilityLabel={`${guests} guests`}>
                {guests}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="One guest more"
                disabled={guests >= MAX_GUESTS}
                onPress={() => onChange({ ...value, guests: Math.min(MAX_GUESTS, guests + 1) })}
                style={[styles.step, { borderColor: theme.line3 }, guests >= MAX_GUESTS && styles.stepOff]}>
                <ThemedText type="label">+</ThemedText>
              </Pressable>
            </View>
          </View>

          <View style={styles.group}>
            <ThemedText type="label">How much time do you have today?</ThemedText>
            <Segmented options={TIMES} value={time} onChange={(t) => onChange({ ...value, time: t })} />
          </View>

          <View style={styles.group}>
            <ThemedText type="label">How easy to cook should it be?</ThemedText>
            <Segmented
              options={EFFORTS}
              value={effort}
              onChange={(e) => onChange({ ...value, effort: e as TodayChoice['effort'] })}
            />
          </View>

          <View style={styles.group}>
            <ThemedText type="label">What cuisine today?</ThemedText>
            <TextInput
              accessibilityLabel="Search cuisines"
              value={search}
              onChangeText={setSearch}
              placeholder="Search, e.g. Thai, Greek"
              placeholderTextColor={theme.ink3}
              autoCorrect={false}
              style={[styles.search, { color: theme.ink, backgroundColor: theme.bg, borderColor: theme.line3 }]}
            />
            <View style={styles.chips}>
              {query ? null : (
                <Chip label="Any" selected={cuisines.length === 0} onPress={() => onChange({ ...value, cuisines: [] })} />
              )}
              {shown.map((c) => (
                <Chip key={c} label={c} selected={cuisines.includes(c)} onPress={() => toggleCuisine(c)} />
              ))}
            </View>
          </View>

          <View style={styles.group}>
            <ThemedText type="label">Comfort food or adventurous today?</ThemedText>
            <View style={styles.scale} accessibilityRole="adjustable" accessibilityValue={{ text: MOODS[mood] }}>
              <View style={[styles.track, { backgroundColor: theme.line3 }]} />
              {MOODS.map((label, i) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: i === mood }}
                  onPress={() => onChange({ ...value, mood: i })}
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
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 14,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  head: {
    minHeight: 60,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headText: {
    flex: 1,
    gap: 2,
  },
  link: {
    fontWeight: 500,
  },
  festive: {
    flexDirection: 'row',
    paddingBottom: 12,
  },
  body: {
    gap: 18,
    paddingBottom: 16,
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
  guests: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  guestsLabel: {
    flex: 1,
  },
  guestsCount: {
    minWidth: 24,
    textAlign: 'center',
  },
  step: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: {
    opacity: 0.35,
  },
  scaleLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
