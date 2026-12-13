import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, useColorScheme } from 'react-native';

import type { SocialProvider } from '@/lib/social-sign-in';

type Props = {
  provider: SocialProvider;
  mode: 'sign-in' | 'sign-up';
  onPress: () => void;
  disabled?: boolean;
};

/**
 * Brand-approved "Sign in with Google" and "Continue with Facebook" buttons.
 * Same height and corners as the Apple button so the three look like a set.
 *
 * Google: white (light) or #131314 (dark) with a grey outline and the full-colour "G".
 * Facebook: Facebook blue with the white "f" logo.
 * Don't change these colours or logos: both companies' rules forbid it.
 */
export function SocialButton({ provider, mode, onPress, disabled }: Props) {
  const dark = useColorScheme() === 'dark';
  const look =
    provider === 'google'
      ? {
          label: mode === 'sign-in' ? 'Sign in with Google' : 'Sign up with Google',
          logo: require('@/assets/images/google-logo.png'),
          bg: dark ? '#131314' : '#FFFFFF',
          border: dark ? '#8E918F' : '#747775',
          fg: dark ? '#E3E3E3' : '#1F1F1F',
        }
      : {
          label: 'Continue with Facebook',
          logo: require('@/assets/images/facebook-logo.png'),
          bg: '#1877F2',
          border: '#1877F2',
          fg: '#FFFFFF',
        };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={look.label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: look.bg, borderColor: look.border },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}>
      <Image source={look.logo} style={styles.logo} contentFit="contain" />
      <Text style={[styles.label, { color: look.fg }]}>{look.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 56,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 20,
  },
  logo: { width: 22, height: 22 },
  label: { fontSize: 19, fontWeight: 500 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
});
