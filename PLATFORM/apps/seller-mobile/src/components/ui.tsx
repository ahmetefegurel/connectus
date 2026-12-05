/**
 * Ortak arayüz parçaları. Kullanıcılar atölye sahipleri: büyük yazı, büyük dokunma alanı (en az 52pt).
 */
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";

export const colors = {
  primary: "#0B5FFF",
  primaryDark: "#0847C2",
  text: "#111827",
  muted: "#6B7280",
  border: "#D1D5DB",
  bg: "#F3F4F6",
  card: "#FFFFFF",
  danger: "#DC2626",
  success: "#15803D",
  warningBg: "#FEF3C7",
  warningBorder: "#F59E0B",
  warningText: "#78350F",
  infoBg: "#DBEAFE",
  infoText: "#1E3A8A",
  errorBg: "#FEE2E2",
};

type ButtonVariant = "primary" | "secondary" | "danger" | "success";

export function Button({
  title,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg =
    variant === "primary"
      ? colors.primary
      : variant === "danger"
        ? colors.danger
        : variant === "success"
          ? colors.success
          : colors.card;
  const fg = variant === "secondary" ? colors.primary : "#FFFFFF";
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: inactive ? 0.55 : pressed ? 0.8 : 1 },
        variant === "secondary" && styles.buttonSecondary,
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  style,
  ...input
}: TextInputProps & { label: string; hint?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.field, style]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={styles.input} {...input} />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "warning" | "error" | "success"; children: ReactNode }) {
  const palette = {
    info: { bg: colors.infoBg, border: colors.primary, fg: colors.infoText },
    warning: { bg: colors.warningBg, border: colors.warningBorder, fg: colors.warningText },
    error: { bg: colors.errorBg, border: colors.danger, fg: colors.danger },
    success: { bg: "#DCFCE7", border: colors.success, fg: colors.success },
  }[kind];
  return (
    <View style={[styles.notice, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text style={[styles.noticeText, { color: palette.fg }]}>{children}</Text>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

/** İki/üç seçenekli büyük segment düğmesi (Seri/Koli, %10/%20 gibi) */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Seçilebilir çip (kategori, kargo firması vb.) */
export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

export function SwitchRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!value)} style={styles.switchRow} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <Text style={styles.switchLabel}>{label}</Text>
      <Switch value={value} onValueChange={onChange} />
    </Pressable>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export function EmptyState({ text }: { text: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

export function StatusBadge({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "good" | "warn" | "bad" }) {
  const bg = { neutral: "#E5E7EB", good: "#DCFCE7", warn: colors.warningBg, bad: colors.errorBg }[tone];
  const fg = { neutral: colors.text, good: colors.success, warn: colors.warningText, bad: colors.danger }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { padding: 16, paddingBottom: 48, gap: 12 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  button: {
    minHeight: 56,
    borderRadius: 12,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonSecondary: { borderWidth: 2, borderColor: colors.primary },
  buttonText: { fontSize: 18, fontWeight: "700" },
  field: { gap: 6 },
  label: { fontSize: 16, fontWeight: "600", color: colors.text },
  hint: { fontSize: 14, color: colors.muted },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 18,
    backgroundColor: colors.card,
    color: colors.text,
  },
  notice: { borderWidth: 1, borderLeftWidth: 5, borderRadius: 10, padding: 14 },
  noticeText: { fontSize: 16, lineHeight: 22 },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 16, gap: 8 },
  sectionTitle: { fontSize: 19, fontWeight: "700", color: colors.text, marginTop: 8 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 4 },
  rowLabel: { fontSize: 16, color: colors.muted, flexShrink: 0 },
  rowValue: { fontSize: 16, color: colors.text, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  segmented: { flexDirection: "row", gap: 8 },
  segment: {
    flex: 1,
    minHeight: 52,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentActive: { borderColor: colors.primary, backgroundColor: colors.infoBg },
  segmentText: { fontSize: 17, fontWeight: "600", color: colors.text },
  segmentTextActive: { color: colors.primaryDark },
  chip: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.card,
    justifyContent: "center",
  },
  chipSelected: { borderColor: colors.primary, backgroundColor: colors.infoBg },
  chipText: { fontSize: 16, color: colors.text },
  chipTextSelected: { color: colors.primaryDark, fontWeight: "700" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  switchRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 14,
  },
  switchLabel: { fontSize: 17, color: colors.text, fontWeight: "600" },
  empty: { padding: 32, alignItems: "center" },
  emptyText: { fontSize: 17, color: colors.muted, textAlign: "center", lineHeight: 24 },
  badge: { alignSelf: "flex-start", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 14, fontWeight: "700" },
  title: { fontSize: 18, fontWeight: "700", color: colors.text },
  body: { fontSize: 16, color: colors.text, lineHeight: 22 },
  muted: { fontSize: 15, color: colors.muted },
});
