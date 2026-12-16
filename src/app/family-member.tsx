import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';

import { Chip } from '@/components/chip';
import { FoodLoader } from '@/components/food-loader';
import { Button } from '@/components/button';
import { Screen, ScreenHeader, goBack } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  DIETS,
  addFamilyMember,
  dietLabel,
  type Diet,
  deleteFamilyMember,
  familyErrorText,
  getFamilyMember,
  updateFamilyMember,
} from '@/lib/family';
import { parseList } from '@/lib/profile';

/** Add a family member (no id) or edit one (?id=...). */
export default function FamilyMemberScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = !!id;

  const [loaded, setLoaded] = useState(!editing);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [likes, setLikes] = useState('');
  const [dislikes, setDislikes] = useState('');
  const [allergies, setAllergies] = useState('');
  const [eatingTonight, setEatingTonight] = useState(true);
  const [diet, setDiet] = useState<Diet>('');

  useEffect(() => {
    if (!id) return;
    getFamilyMember(id)
      .then((m) => {
        if (!m) {
          Alert.alert('This person was not found');
          goBack();
          return;
        }
        setName(m.name);
        setAge(m.age);
        setLikes(m.likes.join(', '));
        setDislikes(m.dislikes.join(', '));
        setAllergies(m.allergies.join(', '));
        setEatingTonight(m.eatingTonight);
        setDiet(m.diet);
      })
      .catch((e) => Alert.alert('Could not load', familyErrorText(e)))
      .finally(() => setLoaded(true));
  }, [id]);

  const save = async () => {
    if (!name.trim()) {
      Alert.alert('Please add a name');
      return;
    }
    setSaving(true);
    const member = {
      name,
      age,
      likes: parseList(likes),
      dislikes: parseList(dislikes),
      allergies: parseList(allergies),
      eatingTonight,
      diet,
    };
    try {
      if (id) await updateFamilyMember(id, member);
      else await addFamilyMember(member);
      goBack();
    } catch (e) {
      Alert.alert('Could not save', familyErrorText(e));
      setSaving(false);
    }
  };

  const remove = () => {
    if (!id) return;
    Alert.alert(`Remove ${name.trim() || 'this person'}?`, 'They will no longer count for dinners.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setSaving(true);
          try {
            await deleteFamilyMember(id);
            goBack();
          } catch (e) {
            Alert.alert('Could not remove', familyErrorText(e));
            setSaving(false);
          }
        },
      },
    ]);
  };

  const title = editing ? 'Edit person' : 'Add a person';
  const input = [styles.input, { color: theme.ink, borderColor: theme.line3, backgroundColor: theme.surface }];

  if (!loaded) {
    return (
      <Screen header={<ScreenHeader title={title} />}>
        <FoodLoader size="small" style={styles.loading} />
      </Screen>
    );
  }

  return (
    <Screen
      gap={18}
      header={<ScreenHeader title={title} />}
      footer={
        <Button
          variant="strong"
          label={saving ? 'Saving…' : 'Save'}
          onPress={save}
          disabled={saving}
        />
      }>
      <Field label="Name" id="name">
        <TextInput
          accessibilityLabel="Name"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Emma"
          placeholderTextColor={theme.ink3}
          maxLength={40}
          autoFocus={!editing}
          style={input}
        />
      </Field>

      <Field label="Age" id="age">
        <TextInput
          accessibilityLabel="Age"
          value={age}
          onChangeText={setAge}
          placeholder="e.g. Adult, or Child, 9"
          placeholderTextColor={theme.ink3}
          maxLength={40}
          style={input}
        />
      </Field>

      <Field label="Likes" id="likes">
        <TextInput
          accessibilityLabel="Likes"
          value={likes}
          onChangeText={setLikes}
          placeholder="e.g. pasta, chicken"
          placeholderTextColor={theme.ink3}
          style={input}
        />
      </Field>

      <Field label="Won't eat" id="dislikes">
        <TextInput
          accessibilityLabel="Won't eat"
          value={dislikes}
          onChangeText={setDislikes}
          placeholder="e.g. mushrooms, spicy"
          placeholderTextColor={theme.ink3}
          style={input}
        />
      </Field>

      <Field label="Diet" id="diet">
        <View style={styles.chips}>
          {DIETS.map((d) => (
            <Chip key={d.value || 'all'} label={d.label} selected={diet === d.value} onPress={() => setDiet(d.value)} />
          ))}
        </View>
        {diet ? (
          <ThemedText type="caption" color="alertText">
            When {name.trim() || 'they'} {name.trim() ? 'is' : 'are'} eating, every dinner is {dietLabel(diet).toLowerCase()}.
          </ThemedText>
        ) : null}
      </Field>

      <Field label="Allergies" id="allergies">
        <TextInput
          accessibilityLabel="Allergies"
          value={allergies}
          onChangeText={setAllergies}
          placeholder="e.g. nuts, shellfish"
          placeholderTextColor={theme.ink3}
          style={input}
        />
        <ThemedText type="caption" color="alertText">
          Never in any dinner we suggest.
        </ThemedText>
      </Field>

      <ThemedText type="caption" color="ink3">
        Separate several with commas.
      </ThemedText>

      {editing ? (
        <View style={styles.remove}>
          <Button
            variant="link"
            label={`Remove ${name.trim() || 'this person'}`}
            onPress={remove}
            disabled={saving}
          />
        </View>
      ) : null}
    </Screen>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <ThemedText type="label" nativeID={`${id}-label`}>
        {label}
      </ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 48 },
  field: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    fontSize: 17,
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  remove: { alignItems: 'center', marginTop: 4 },
});
