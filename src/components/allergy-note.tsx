import { ThemedText } from '@/components/themed-text';

/**
 * Dinners are checked against the household's allergies, but they are made by AI
 * and can be wrong, and packaged food can contain hidden allergens. Shown under
 * every recipe.
 */
export function AllergyNote() {
  return (
    <ThemedText type="caption" color="ink3">
      Made by AI and checked against your allergies, but mistakes can happen. Always read ingredient
      labels for allergens yourself.
    </ThemedText>
  );
}
