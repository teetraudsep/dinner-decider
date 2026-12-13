import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, type ViewStyle } from 'react-native';

const FOODS = ['🥕', '🍅', '🧅', '🥦', '🧄', '🌶️', '🍋', '🥔'];

type Props = {
  /** "large" while Claude is thinking, "small" while a list loads. */
  size?: 'small' | 'large';
  style?: ViewStyle;
};

/**
 * The app's "thinking" animation: food going round in a circle.
 * Used instead of the standard spinner. Uses React Native's built-in Animated,
 * so no extra package. With Reduce Motion switched on, the food stands still.
 */
export function FoodLoader({ size = 'large', style }: Props) {
  const [spin] = useState(() => new Animated.Value(0));
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 3200,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin, reduceMotion]);

  const large = size === 'large';
  const box = large ? 120 : 64;
  const emoji = large ? 26 : 15;
  const foods = large ? FOODS : FOODS.slice(0, 6);
  const radius = box / 2 - emoji * 0.75;

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  // Each food turns back the other way, so it stays upright while the ring goes round.
  const counter = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] });

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Thinking"
      style={[{ width: box, height: box, alignSelf: 'center' }, style]}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
        {foods.map((food, i) => {
          const angle = (i / foods.length) * 2 * Math.PI;
          const cell = emoji * 1.4;
          return (
            <Animated.View
              key={food}
              style={[
                styles.cell,
                {
                  width: cell,
                  height: cell,
                  left: box / 2 + radius * Math.sin(angle) - cell / 2,
                  top: box / 2 - radius * Math.cos(angle) - cell / 2,
                  transform: [{ rotate: counter }],
                },
              ]}>
              <Text style={{ fontSize: emoji, lineHeight: cell }}>{food}</Text>
            </Animated.View>
          );
        })}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  cell: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
