import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { Chip } from "@/components/chip";
import { Icon } from "@/components/icon";
import { FontFamily } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

type PickFieldProps = {
  /** Read out by VoiceOver, e.g. "Allergies". */
  label: string;
  /** The ready-made choices. Anything else is typed under "Other". */
  options: readonly string[];
  value: string[];
  onChange: (value: string[]) => void;
  /** Shown in the closed box when nothing is picked. */
  placeholder: string;
  /** One answer only (e.g. age): picking closes the list. */
  single?: boolean;
  /** Hint inside the "Other" box. */
  otherPlaceholder?: string;
};

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A drop-down that opens into big tap-to-pick choices, with "Other" to type your own.
 * Closed, it shows what is picked; tap it to open or close.
 */
export function PickField({
  label,
  options,
  value,
  onChange,
  placeholder,
  single = false,
  otherPlaceholder = "Type your own",
}: PickFieldProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [other, setOther] = useState("");

  // Your own answers stay in the list as picked choices, so they can be tapped off.
  const custom = value.filter((v) => !options.some((o) => same(o, v)));
  const choices = [...options, ...custom];
  const isPicked = (c: string) => value.some((v) => same(v, c));

  const close = () => {
    setOpen(false);
    setTyping(false);
    setOther("");
  };

  const pick = (c: string) => {
    if (single) {
      onChange(isPicked(c) ? [] : [c]);
      if (!isPicked(c)) close();
      return;
    }
    onChange(isPicked(c) ? value.filter((v) => !same(v, c)) : [...value, c]);
  };

  const addOther = () => {
    const text = other.trim();
    if (!text) return;
    // Typed something that is already a choice: just pick that one.
    const known = choices.find((c) => same(c, text));
    const entry = known ?? text[0].toUpperCase() + text.slice(1);
    if (single) {
      onChange([entry]);
      close();
      return;
    }
    if (!isPicked(entry)) onChange([...value, entry]);
    setOther("");
    setTyping(false);
  };

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value.length ? value.join(", ") : "none picked"}`}
        accessibilityHint={
          open ? "Closes the list" : "Opens a list to pick from"
        }
        accessibilityState={{ expanded: open }}
        onPress={() => (open ? close() : setOpen(true))}
        style={[
          styles.box,
          {
            backgroundColor: theme.surface,
            borderColor: open ? theme.green : theme.line3,
            borderWidth: open ? 2 : 1,
          },
        ]}
      >
        <Text
          numberOfLines={2}
          style={[
            styles.boxText,
            { color: value.length ? theme.ink : theme.ink3 },
          ]}
        >
          {value.length ? value.join(", ") : placeholder}
        </Text>
        <Icon name={open ? "up" : "down"} color={theme.ink2} size={20} />
      </Pressable>

      {open ? (
        <View
          style={[
            styles.panel,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
        >
          <View style={styles.chips}>
            {choices.map((c) => (
              <Chip
                key={c}
                label={c}
                selected={isPicked(c)}
                onPress={() => pick(c)}
              />
            ))}
            <Chip
              label={typing ? "Other" : "+ Other"}
              selected={typing}
              onPress={() => setTyping((t) => !t)}
            />
          </View>

          {typing ? (
            <View style={styles.otherRow}>
              <View style={styles.otherBox}>
                <TextInput
                  accessibilityLabel={`Other ${label.toLowerCase()}`}
                  value={other}
                  onChangeText={setOther}
                  placeholder={otherPlaceholder}
                  placeholderTextColor={theme.ink3}
                  autoFocus
                  maxLength={40}
                  returnKeyType="done"
                  onSubmitEditing={addOther}
                  style={[
                    styles.otherInput,
                    {
                      color: theme.ink,
                      borderColor: theme.line3,
                      backgroundColor: theme.bg,
                    },
                  ]}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={addOther}
                disabled={!other.trim()}
                style={[
                  styles.addButton,
                  {
                    backgroundColor: other.trim() ? theme.strong : theme.line3,
                  },
                ]}
              >
                <Text style={[styles.addText, { color: theme.onStrong }]}>
                  Add
                </Text>
              </Pressable>
            </View>
          ) : null}

          {!single ? (
            <View style={styles.done}>
              <Button variant="link" label="Done" onPress={close} />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  box: {
    minHeight: 50,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  boxText: {
    flex: 1,
    fontFamily: FontFamily.body,
    fontSize: 17,
  },
  panel: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 12,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  otherRow: {
    flexDirection: "row",
    gap: 8,
  },
  otherBox: { flex: 1, minWidth: 0 },
  otherInput: {
    width: "100%",
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  addButton: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  addText: {
    fontFamily: FontFamily.body,
    fontSize: 16,
    fontWeight: 700,
  },
  done: { alignItems: "flex-end", marginVertical: -10 },
});
