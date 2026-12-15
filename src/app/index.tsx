import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { CenteredColumn, ScreenPadding } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { allowanceLine, getAllowance, type Allowance } from '@/lib/allowance';
import { listFamily } from '@/lib/family';

const FAMILY_NUDGE_KEY = 'family-nudge-dismissed';

/** "Thursday evening" */
function greeting(now = new Date()) {
  const day = now.toLocaleDateString('en-US', { weekday: 'long' });
  const hour = now.getHours();
  const part = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  return `${day} ${part}`;
}

export default function HomeScreen() {
  const theme = useTheme();
  // Bigger main button on iPad, where there is lots of room.
  const wide = useWindowDimensions().width >= 700;
  const [allowance, setAllowance] = useState<Allowance | null>(null);
  const [showFamilyNudge, setShowFamilyNudge] = useState(false);

  const dismissFamilyNudge = () => {
    setShowFamilyNudge(false);
    AsyncStorage.setItem(FAMILY_NUDGE_KEY, '1').catch(() => {});
  };

  // Refresh the trial / free-dinner line every time Home comes back on screen.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getAllowance().then((a) => active && setAllowance(a));
      // Nudge new users to add their family (allergies!) until they add someone or tap ✕.
      Promise.all([
        AsyncStorage.getItem(FAMILY_NUDGE_KEY).catch(() => null),
        listFamily().catch(() => null),
      ]).then(([dismissed, family]) => {
        if (active) setShowFamilyNudge(!dismissed && family !== null && family.length === 0);
      });
      return () => {
        active = false;
      };
    }, []),
  );

  // The server checks again on every scan; this just saves a wasted photo session.
  const canDecide = allowance?.can_decide ?? true;
  const isPremium = allowance?.plan === 'premium';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <ScrollView contentContainerStyle={styles.column}>
        <View style={styles.topBar}>
          <View style={styles.topText}>
            <ThemedText type="small" color="ink3">
              {greeting()}
            </ThemedText>
            <ThemedText type="brand">Dinner Decider</ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Profile and settings"
            onPress={() => router.push('/profile')}
            style={[styles.profile, { backgroundColor: theme.surface, borderColor: theme.line2 }]}>
            <Icon name="person" color={theme.ink} size={22} />
          </Pressable>
        </View>

        {showFamilyNudge ? (
          <View style={[styles.nudge, { backgroundColor: theme.chip }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Set up your family. Add allergies and who's eating."
              onPress={() => router.push('/family')}
              style={styles.nudgeMain}>
              <Icon name="person" color={theme.chipText} size={22} />
              <View style={styles.nudgeText}>
                <ThemedText color="chipText" style={styles.nudgeTitle}>
                  Set up your family
                </ThemedText>
                <ThemedText type="small" color="chipText">
                  Add allergies and tastes so every dinner fits everyone.
                </ThemedText>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Not now"
              hitSlop={12}
              onPress={dismissFamilyNudge}
              style={styles.nudgeClose}>
              <Icon name="close" color={theme.chipText} size={18} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.center}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="What's for dinner? Take photos of your fridge"
            onPress={() => router.push(canDecide ? '/capture' : '/limit')}
            style={({ pressed }) => [
              styles.bigCircle,
              wide && styles.bigCircleWide,
              { backgroundColor: theme.accent },
              pressed && styles.pressed,
            ]}>
            <Icon name="camera" color={theme.onAccent} size={44} />
            <ThemedText type="headline" color="onAccent" style={[styles.circleText, wide && styles.circleTextWide]}>
              {"What's for\ndinner?"}
            </ThemedText>
          </Pressable>
          <ThemedText color="ink2" style={styles.tagline}>
            Snap your fridge. We&apos;ll decide.
          </ThemedText>
        </View>

        <View style={styles.bottom}>
          <ThemedText type="small" color="ink2" style={styles.textCenter}>
            {allowanceLine(allowance)}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPremium ? "I'm in a grocery store" : "I'm in a grocery store, Premium"}
            onPress={() => router.push('/shop')}
            style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.line2 }]}>
            <View style={styles.rowLeft}>
              <Icon name="cart" color={theme.ink} size={20} />
              <ThemedText style={styles.rowLabel}>I&apos;m in a grocery store</ThemedText>
            </View>
            {isPremium ? null : <Icon name="lock" color={theme.ink3} size={16} />}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Past dinners"
            onPress={() => router.push('/history')}
            style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.line2 }]}>
            <View style={styles.rowLeft}>
              <Icon name="clock" color={theme.ink} size={20} />
              <ThemedText style={styles.rowLabel}>Past dinners</ThemedText>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPremium ? 'Weekly planner' : 'Weekly planner, Premium'}
            onPress={() => router.push('/planner')}
            style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.line2 }]}>
            <View style={styles.rowLeft}>
              <Icon name="calendar" color={theme.ink} size={20} />
              <ThemedText style={styles.rowLabel}>Weekly planner</ThemedText>
            </View>
            {isPremium ? null : <Icon name="lock" color={theme.ink3} size={16} />}
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  // Centered column on iPad. Scrolls only if the window is too short
  // (small phone, iPad in landscape or in a small window).
  column: {
    ...CenteredColumn,
    flexGrow: 1,
    paddingHorizontal: ScreenPadding,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 16,
  },
  topText: {
    gap: 2,
  },
  profile: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nudge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    marginTop: 16,
    paddingLeft: 16,
  },
  nudgeMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  nudgeText: {
    flex: 1,
    gap: 2,
  },
  nudgeTitle: {
    fontWeight: '700',
  },
  nudgeClose: {
    padding: 16,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  bigCircle: {
    width: 260,
    height: 260,
    borderRadius: 130,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    shadowColor: '#B03D1A',
    shadowOpacity: 0.28,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 18 },
    elevation: 10,
  },
  bigCircleWide: {
    width: 340,
    height: 340,
    borderRadius: 170,
  },
  circleTextWide: {
    fontSize: 38,
    lineHeight: 42,
  },
  circleText: {
    fontSize: 30,
    lineHeight: 33,
    textAlign: 'center',
  },
  pressed: {
    transform: [{ scale: 0.97 }],
  },
  tagline: {
    textAlign: 'center',
  },
  bottom: {
    gap: 14,
    paddingBottom: 16,
  },
  textCenter: {
    textAlign: 'center',
  },
  row: {
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowLabel: {
    fontWeight: 500,
  },
});
