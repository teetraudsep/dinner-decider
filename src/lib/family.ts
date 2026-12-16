import { supabase } from '@/lib/supabase';

/** One person in the household. Mirrors the `family_members` table. */
export type FamilyMember = {
  id: string;
  name: string;
  /** Free text, e.g. "Adult" or "Child, 9". */
  age: string;
  likes: string[];
  /** Foods they won't eat (a preference). */
  dislikes: string[];
  /** Hard constraint: a suggestion must never include these. */
  allergies: string[];
  eatingTonight: boolean;
  /** Treated like an allergy whenever they are eating. */
  diet: Diet;
};

/** '' = eats everything. */
export type Diet = '' | 'vegetarian' | 'vegan' | 'pescatarian' | 'halal' | 'kosher';

export const DIETS: { value: Diet; label: string }[] = [
  { value: '', label: 'Eats everything' },
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'pescatarian', label: 'Pescatarian' },
  { value: 'halal', label: 'Halal' },
  { value: 'kosher', label: 'Kosher' },
];

/** "Vegan" for 'vegan'; '' for no diet. */
export const dietLabel = (diet: Diet) => (diet ? DIETS.find((d) => d.value === diet)?.label ?? '' : '');

export type NewFamilyMember = Omit<FamilyMember, 'id'>;

type Row = {
  id: string;
  name: string;
  age: string;
  likes: string[];
  dislikes: string[];
  allergies: string[];
  eating_tonight: boolean;
  diet: string | null;
};

const COLUMNS = 'id, name, age, likes, dislikes, allergies, eating_tonight, diet';

const fromRow = (r: Row): FamilyMember => ({
  id: r.id,
  name: r.name,
  age: r.age,
  likes: r.likes,
  dislikes: r.dislikes,
  allergies: r.allergies,
  eatingTonight: r.eating_tonight,
  diet: DIETS.find((d) => d.value === r.diet)?.value ?? '',
});

const toRow = (m: NewFamilyMember): Omit<Row, 'id'> => ({
  name: m.name.trim(),
  age: m.age.trim(),
  likes: m.likes,
  dislikes: m.dislikes,
  allergies: m.allergies,
  eating_tonight: m.eatingTonight,
  diet: m.diet,
});

/** Everyone in the signed-in user's family (row-level security returns only theirs). */
export async function listFamily(): Promise<FamilyMember[]> {
  const { data, error } = await supabase
    .from('family_members')
    .select(COLUMNS)
    .order('created_at')
    .returns<Row[]>();
  if (error) throw error;
  return (data ?? []).map(fromRow);
}

export async function getFamilyMember(id: string): Promise<FamilyMember | null> {
  const { data, error } = await supabase
    .from('family_members')
    .select(COLUMNS)
    .eq('id', id)
    .maybeSingle<Row>();
  if (error) throw error;
  return data ? fromRow(data) : null;
}

/** Add a person. The database fills in user_id from the login. */
export async function addFamilyMember(member: NewFamilyMember): Promise<void> {
  const { error } = await supabase.from('family_members').insert(toRow(member));
  if (error) throw error;
}

export async function updateFamilyMember(id: string, member: NewFamilyMember): Promise<void> {
  const { error } = await supabase.from('family_members').update(toRow(member)).eq('id', id);
  if (error) throw error;
}

export async function setEatingTonight(id: string, eating: boolean): Promise<void> {
  const { error } = await supabase
    .from('family_members')
    .update({ eating_tonight: eating })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteFamilyMember(id: string): Promise<void> {
  const { error } = await supabase.from('family_members').delete().eq('id', id);
  if (error) throw error;
}

/** A friendly message for a failed family request. */
export function familyErrorText(e: unknown): string {
  const msg = (e as { message?: string }).message ?? String(e);
  if (/family_members/.test(msg) && /(does not exist|could not find)/i.test(msg)) {
    return 'The family table is missing. Run the family_members SQL from supabase/migrations in the Supabase SQL Editor.';
  }
  if (/diet/.test(msg) && /(does not exist|could not find)/i.test(msg)) {
    return 'The diet column is missing. Run the add_member_diet SQL from supabase/migrations in the Supabase SQL Editor.';
  }
  return msg;
}

/** Soft background colours for the avatar circles, picked by position. */
const TINTS = ['#F6D3C4', '#D7E6DC', '#F4E3B8', '#D6DFF0', '#E8D6EE', '#D4ECEA'];
export const tintFor = (index: number) => TINTS[index % TINTS.length];
