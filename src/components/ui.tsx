// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  type StyleProp,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from "react-native";
import i18n from "../i18n";
import { colors, spacing } from "../theme";

export function Button({
  title,
  onPress,
  variant = "primary",
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg =
    variant === "primary"
      ? colors.gold
      : variant === "danger"
        ? colors.red
        : variant === "ghost"
          ? "transparent"
          : colors.panelAlt;
  const fg = variant === "primary" ? colors.onAccent : variant === "danger" ? "#1b140c" : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
        variant === "ghost" && { borderWidth: 1, borderColor: colors.border },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text style={styles.heading}>{children}</Text>;
}

export function Label({ children }: { children: ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

/** Red dot + reason: the setting is not used by the current backend / model (v0.4). */
export function UnusedNote({ reason }: { reason?: string }) {
  if (!reason) return null;
  // Reasons from settings/samplers.ts are i18n keys; anything else is shown as is.
  const text = reason.startsWith("unused.") ? i18n.t(reason) : reason;
  return <Text style={{ color: colors.red, fontSize: 12, marginTop: -2, marginBottom: 4 }}>● {text}</Text>;
}

export function Field({ label, help, unused, ...props }: TextInputProps & { label: string; help?: string; unused?: string }) {
  return (
    <View style={{ marginBottom: spacing(3) }}>
      <Label>
        {unused ? <Text style={{ color: colors.red }}>● </Text> : null}
        {label}
      </Label>
      <UnusedNote reason={unused} />
      <TextInput
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: "top" }, props.style]}
      />
      {help ? <Muted>{help}</Muted> : null}
    </View>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  float,
  unused,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  float?: boolean;
  unused?: string;
}) {
  return (
    <Field
      label={label}
      unused={unused}
      keyboardType="numeric"
      defaultValue={String(value)}
      onEndEditing={(e) => {
        const n = float ? Number.parseFloat(e.nativeEvent.text) : Number.parseInt(e.nativeEvent.text, 10);
        if (Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

export function Toggle({ label, value, onChange, unused }: { label: string; value: boolean; onChange: (v: boolean) => void; unused?: string }) {
  return (
    <View>
      <View style={styles.toggleRow}>
        <Text style={[styles.text, { flex: 1 }]}>
          {unused ? <Text style={{ color: colors.red }}>● </Text> : null}
          {label}
        </Text>
        <Switch value={value} onValueChange={onChange} thumbColor={value ? colors.gold : colors.muted} />
      </View>
      <UnusedNote reason={unused} />
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          onPress={() => onChange(o.value)}
          style={[styles.segment, o.value === value && { backgroundColor: colors.gold }]}
        >
          <Text style={[styles.segmentText, o.value === value && { color: colors.onAccent }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
  button: {
    paddingVertical: spacing(3),
    paddingHorizontal: spacing(4),
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: spacing(1),
  },
  buttonText: { fontSize: 16, fontWeight: "600" },
  card: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing(4),
    marginBottom: spacing(3),
  },
  heading: { color: colors.gold, fontSize: 24, fontWeight: "700", marginBottom: spacing(3) },
  label: { color: colors.cyan, fontSize: 14, marginBottom: spacing(1) },
  muted: { color: colors.muted, fontSize: 13, marginTop: spacing(1) },
  text: { color: colors.text, fontSize: 16 },
  input: {
    backgroundColor: colors.panelAlt,
    color: colors.text,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: spacing(3),
    paddingVertical: spacing(2),
    fontSize: 16,
  },
  toggleRow: { flexDirection: "row", alignItems: "center", marginBottom: spacing(3) },
  segmented: { flexDirection: "row", flexWrap: "wrap", gap: spacing(2), marginBottom: spacing(3) },
  segment: {
    paddingVertical: spacing(2),
    paddingHorizontal: spacing(3),
    borderRadius: 8,
    backgroundColor: colors.panelAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentText: { color: colors.text, fontSize: 14 },
  });

export const styles = makeStyles();
/** v0.6: re-reads the theme colors after applyTheme(). */
export function refreshStyles(): void {
  Object.assign(styles, makeStyles());
}
