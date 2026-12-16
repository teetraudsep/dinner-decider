import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';

import { FoodLoader } from '@/components/food-loader';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, goBack } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  dietLabel,
  familyErrorText,
  listFamily,
  setEatingTonight,
  tintFor,
  type FamilyMember,
} from '@/lib/family';

export default function FamilyScreen() {
  const theme = useTheme();
  const [members, setMembers] = useState<FamilyMember[] | null>(null);

  // Reload every time this screen shows, so edits from the member screen appear.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      listFamily()
        .then((list) => active && setMembers(list))
        .catch((e) => {
          if (!active) return;
          setMembers([]);
          Alert.alert('Could not load your family', familyErrorText(e));
        });
      return () => {
        active = false;
      };
    }, []),
  );

  // Flip the switch right away, save in the background, undo if saving fails.
  const setEating = async (id: string, eating: boolean) => {
    setMembers((list) => list?.map((m) => (m.id === id ? { ...m, eatingTonight: eating } : m)) ?? null);
    try {
      await setEatingTonight(id, eating);
    } catch (e) {
      setMembers((list) => list?.map((m) => (m.id === id ? { ...m, eatingTonight: !eating } : m)) ?? null);
      Alert.alert('Could not save', familyErrorText(e));
    }
  };

  const tag = (bg: string) => [styles.tag, { backgroundColor: bg }];

  return (
    <Screen
      gap={10}
      header={<ScreenHeader title="Your family" subtitle="Tap a person to edit. Toggle who's eating tonight." />}
      footer={<Button variant="strong" label="Done" onPress={goBack} />}>
      {members === null ? (
        <FoodLoader size="small" style={styles.loading} />
      ) : members.length === 0 ? (
        <ThemedText color="ink2" style={styles.empty}>
          No one added yet. Add each person so every dinner fits them.
        </ThemedText>
      ) : null}

      {members?.map((m, i) => (
        <Pressable
          key={m.id}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${m.name}`}
          onPress={() => router.push({ pathname: '/family-member', params: { id: m.id } })}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.line }]}>
          <View style={styles.top}>
            <View style={[styles.avatar, { backgroundColor: tintFor(i) }]}>
              <ThemedText style={styles.initial}>{m.name.trim()[0]?.toUpperCase()}</ThemedText>
            </View>
            <View style={styles.flex}>
              <ThemedText style={styles.bold}>{m.name}</ThemedText>
              <ThemedText type="caption" color="ink2">
                {m.age ? `${m.age} · ` : ''}Edit ›
              </ThemedText>
            </View>
            <View style={styles.tonight}>
              <ThemedText type="caption" color="ink2">
                Tonight
              </ThemedText>
              <Switch
                accessibilityLabel={`${m.name} is eating tonight`}
                value={m.eatingTonight}
                onValueChange={(v) => setEating(m.id, v)}
                trackColor={{ true: theme.green, false: theme.line3 }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>
          {m.likes.length + m.dislikes.length + m.allergies.length > 0 || m.diet ? (
            <View style={styles.tags}>
              {m.diet ? (
                <ThemedText type="caption" style={[tag(theme.allergy), styles.allergy]}>
                  {dietLabel(m.diet)}
                </ThemedText>
              ) : null}
              {m.likes.map((l) => (
                <ThemedText key={`l-${l}`} type="caption" color="chipText" style={tag(theme.chip)}>
                  Likes {l}
                </ThemedText>
              ))}
              {m.dislikes.map((a) => (
                <ThemedText key={`d-${a}`} type="caption" color="avoidText" style={tag(theme.avoidBg)}>
                  No {a}
                </ThemedText>
              ))}
              {m.allergies.map((a) => (
                <ThemedText key={`a-${a}`} type="caption" style={[tag(theme.allergy), styles.allergy]}>
                  Allergy: {a}
                </ThemedText>
              ))}
            </View>
          ) : null}
        </Pressable>
      ))}

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/family-member')}
        style={[styles.add, { borderColor: theme.dashed }]}>
        <Icon name="plus" color={theme.ink} size={18} />
        <ThemedText style={styles.addLabel}>Add family member</ThemedText>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 48 },
  empty: { fontSize: 16, textAlign: 'center', marginVertical: 16 },
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    paddingLeft: 16,
    gap: 10,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: {
    color: '#1B2620',
    fontWeight: 700,
  },
  tonight: {
    alignItems: 'center',
    gap: 2,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tag: {
    fontSize: 13,
    fontWeight: 500,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  allergy: {
    color: '#FFFFFF',
    fontWeight: 700,
  },
  add: {
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addLabel: {
    fontSize: 16,
    fontWeight: 500,
  },
});
