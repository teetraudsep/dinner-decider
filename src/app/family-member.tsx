import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';

import { FoodLoader } from '@/components/food-loader';
import { Button } from '@/components/button';
import { PickField } from '@/components/pick-field';
import { Screen, ScreenHeader, goBack } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import {
  AGE_OPTIONS,
  ALLERGY_OPTIONS,
  DISLIKE_OPTIONS,
  LIKE_OPTIONS,
} from '@/constants/food-options';
import { useTheme } from '@/hooks/use-theme';
import {
  addFamilyMember,
  deleteFamilyMember,
  familyErrorText,
  getFamilyMember,
  updateFamilyMember,
} from '@/lib/family';

/** Add a family member (no id) or edit one (?id=...). */
export default function FamilyMemberScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = !!id;

  const [loaded, setLoaded] = useState(!editing);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [likes, setLikes] = useState<string[]>([]);
  const [dislikes, setDislikes] = useState<string[]>([]);
  const [allergies, setAllergies] = useState<string[]>([]);
  const [eatingTonight, setEatingTonight] = useState(true);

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
        setLikes(m.likes);
        setDislikes(m.dislikes);
        setAllergies(m.allergies);
        setEatingTonight(m.eatingTonight);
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
      likes,
      dislikes,
      allergies,
      eatingTonight,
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
        <PickField
          label="Age"
          single
          options={AGE_OPTIONS}
          value={age ? [age] : []}
          onChange={(v) => setAge(v[0] ?? '')}
          placeholder="Choose age"
          otherPlaceholder="e.g. Grandma, 70"
        />
      </Field>

      <Field label="Likes" id="likes">
        <PickField
          label="Likes"
          options={LIKE_OPTIONS}
          value={likes}
          onChange={setLikes}
          placeholder="Choose what they like"
          otherPlaceholder="e.g. tacos"
        />
      </Field>

      <Field label="Won't eat" id="dislikes">
        <PickField
          label="Won't eat"
          options={DISLIKE_OPTIONS}
          value={dislikes}
          onChange={setDislikes}
          placeholder="Choose what they won't eat"
          otherPlaceholder="e.g. broccoli"
        />
      </Field>

      <Field label="Allergies" id="allergies">
        <PickField
          label="Allergies"
          options={ALLERGY_OPTIONS}
          value={allergies}
          onChange={setAllergies}
          placeholder="None"
          otherPlaceholder="e.g. kiwi"
        />
        <ThemedText type="caption" color="alertText">
          Never in any dinner we suggest.
        </ThemedText>
      </Field>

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
  input: {
    fontSize: 17,
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  remove: { alignItems: 'center', marginTop: 4 },
});
