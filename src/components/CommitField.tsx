// SPDX-License-Identifier: AGPL-3.0-or-later
// Text field that edits locally and commits when editing ends (avoids rewriting the
// game store, and triggering autosave, on every keystroke). Follows external changes
// (e.g. a consolidation) while it is not focused.

import { useEffect, useRef, useState } from "react";
import { TextInput, type TextInputProps, View } from "react-native";
import { colors, spacing } from "../theme";
import { Label, Muted, styles } from "./ui";

export function CommitField({
  label,
  value,
  onCommit,
  help,
  minHeight,
  ...props
}: Omit<TextInputProps, "value" | "onChangeText"> & {
  label?: string;
  value: string;
  onCommit: (text: string) => void;
  help?: string;
  minHeight?: number;
}) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);

  const commit = () => {
    focused.current = false;
    if (draft !== value) onCommit(draft);
  };

  return (
    <View style={{ marginBottom: spacing(3) }}>
      {label ? <Label>{label}</Label> : null}
      <TextInput
        placeholderTextColor={colors.muted}
        autoCorrect={false}
        {...props}
        value={draft}
        onChangeText={setDraft}
        onFocus={() => {
          focused.current = true;
        }}
        onBlur={commit}
        onEndEditing={commit}
        style={[styles.input, props.multiline && { minHeight: minHeight ?? 90, textAlignVertical: "top" }, props.style]}
      />
      {help ? <Muted>{help}</Muted> : null}
    </View>
  );
}
