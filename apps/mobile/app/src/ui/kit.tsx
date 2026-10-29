import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type RefreshControlProps,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  InfoIcon,
  KeyIcon,
  NoteIcon,
  WarningIcon,
} from './icons';
import { radius, space, themed, type, useColors, type Palette } from './theme';

// ---- Text ----

type Variant = keyof typeof type;
type Ink =
  'ink' | 'secondary' | 'muted' | 'faint' | 'brand' | 'danger' | 'caution' | 'success' | 'onBrand';

function inkColor(c: Palette, ink: Ink): string {
  switch (ink) {
    case 'secondary':
      return c.inkSecondary;
    case 'muted':
      return c.inkMuted;
    case 'faint':
      return c.inkFaint;
    case 'brand':
      return c.brandText;
    case 'danger':
      return c.danger;
    case 'caution':
      return c.cautionStrong;
    case 'success':
      return c.success;
    case 'onBrand':
      return c.onBrand;
    default:
      return c.ink;
  }
}

export function T({
  v = 'body',
  ink = 'ink',
  center = false,
  style,
  children,
  testID,
  numberOfLines,
  selectable,
  header = false,
}: {
  v?: Variant;
  ink?: Ink;
  center?: boolean;
  style?: StyleProp<TextStyle> | undefined;
  children: ReactNode;
  testID?: string | undefined;
  numberOfLines?: number | undefined;
  selectable?: boolean | undefined;
  header?: boolean;
}) {
  const c = useColors();
  return (
    <Text
      testID={testID}
      numberOfLines={numberOfLines}
      selectable={selectable}
      accessibilityRole={header ? 'header' : undefined}
      style={[type[v], { color: inkColor(c, ink) }, center && { textAlign: 'center' }, style]}
    >
      {children}
    </Text>
  );
}

// ---- Screens ----

/**
 * A full screen: the canvas, the system bar insets, a fixed header and footer, and a scrolling
 * body that leaves room for the keyboard.
 */
export function Screen({
  children,
  header,
  footer,
  scroll = true,
  padded = true,
  refreshControl,
  testID,
  topInset = true,
}: {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
  testID?: string;
  topInset?: boolean;
}) {
  const s = useKit();
  const insets = useSafeAreaInsets();
  const body = [
    s.body,
    padded && s.padded,
    !footer && { paddingBottom: space.xxl + insets.bottom },
  ];
  return (
    <KeyboardAvoidingView
      testID={testID}
      style={[s.screen, { paddingTop: topInset && !header ? insets.top : 0 }]}
      behavior="height"
    >
      {header}
      {scroll ? (
        <ScrollView
          style={s.fill}
          contentContainerStyle={body}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[s.fill, ...body]}>{children}</View>
      )}
      {footer ? (
        <View style={[s.footer, { paddingBottom: space.lg + insets.bottom }]}>{footer}</View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

/** The bar at the top of a pushed screen: back, a title, and actions on the right. */
export function TopBar({
  title,
  onBack,
  backTestID,
  backLabel = 'Back',
  right,
}: {
  title?: string;
  onBack?: () => void;
  backTestID?: string;
  backLabel?: string;
  right?: ReactNode;
}) {
  const s = useKit();
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.topBar, { paddingTop: insets.top + space.xs }]}>
      <View style={s.topSide}>
        {onBack ? (
          <Pressable
            testID={backTestID}
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            hitSlop={12}
            onPress={onBack}
            style={({ pressed }) => [s.iconButton, pressed && s.pressed]}
          >
            <ChevronLeftIcon color={c.ink} size={24} />
          </Pressable>
        ) : null}
      </View>
      <T v="subheading" numberOfLines={1} style={s.topTitle} header>
        {title ?? ''}
      </T>
      <View style={[s.topSide, s.topRight]}>{right}</View>
    </View>
  );
}

export function LargeTitle({
  children,
  subtitle,
  right,
}: {
  children: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
}) {
  const s = useKit();
  return (
    <View style={s.largeTitle}>
      <View style={s.fill}>
        <T v="title" header>
          {children}
        </T>
        {subtitle ? (
          <View style={s.subtitle}>
            {typeof subtitle === 'string' ? (
              <T v="small" ink="muted">
                {subtitle}
              </T>
            ) : (
              subtitle
            )}
          </View>
        ) : null}
      </View>
      {right ? <View style={s.titleRight}>{right}</View> : null}
    </View>
  );
}

export function Stack({
  gap = space.md,
  children,
  style,
}: {
  gap?: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[{ gap }, style]}>{children}</View>;
}

export function HStack({
  gap = space.sm,
  children,
  style,
  center = true,
}: {
  gap?: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  center?: boolean;
}) {
  return (
    <View
      style={[{ flexDirection: 'row', gap, alignItems: center ? 'center' : 'flex-start' }, style]}
    >
      {children}
    </View>
  );
}

// ---- Buttons ----

export type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSoft';

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  busy = false,
  disabled = false,
  testID,
  size = 'md',
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: (color: string) => ReactNode;
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
}) {
  const s = useKit();
  const c = useColors();
  const inactive = disabled || busy;
  const fg =
    kind === 'primary' || kind === 'danger'
      ? c.onBrand
      : kind === 'dangerSoft'
        ? c.danger
        : kind === 'ghost'
          ? c.brandText
          : c.ink;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        size === 'lg' && s.buttonLg,
        size === 'sm' && s.buttonSm,
        s[kind],
        pressed && s.buttonPressed,
        disabled && !busy && s.disabled,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? icon(fg) : null}
          <Text style={[size === 'sm' ? type.smallStrong : type.bodyStrong, { color: fg }]}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  testID,
  tone = 'plain',
  disabled = false,
  busy = false,
}: {
  icon: (color: string) => ReactNode;
  label: string;
  onPress: () => void;
  testID?: string;
  tone?: 'plain' | 'soft' | 'brand';
  disabled?: boolean;
  busy?: boolean;
}) {
  const s = useKit();
  const c = useColors();
  const color = tone === 'brand' ? c.onBrand : tone === 'soft' ? c.brandText : c.ink;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || busy}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        s.iconButton,
        tone === 'soft' && s.iconSoft,
        tone === 'brand' && s.iconBrand,
        pressed && s.pressed,
        disabled && s.disabled,
      ]}
    >
      {busy ? <ActivityIndicator color={color} size="small" /> : icon(color)}
    </Pressable>
  );
}

/** A plain text link. */
export function Link({
  title,
  onPress,
  testID,
  ink = 'brand',
}: {
  title: string;
  onPress: () => void;
  testID?: string;
  ink?: Ink;
}) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} hitSlop={10}>
      {({ pressed }) => (
        <T v="smallStrong" ink={ink} style={pressed ? { opacity: 0.6 } : undefined}>
          {title}
        </T>
      )}
    </Pressable>
  );
}

// ---- Fields ----

export function Field({
  label,
  testID,
  secure = false,
  mono = false,
  hint,
  error,
  right,
  ...input
}: {
  label: string;
  testID: string;
  secure?: boolean;
  mono?: boolean;
  hint?: ReactNode;
  error?: string | null;
  right?: ReactNode;
} & Omit<TextInputProps, 'style' | 'secureTextEntry'>) {
  const s = useKit();
  const c = useColors();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <View style={s.field}>
      <T v="label" ink="secondary">
        {label}
      </T>
      <View
        style={[
          s.inputBox,
          input.multiline && s.inputMulti,
          focused && s.inputFocused,
          error ? s.inputError : null,
        ]}
      >
        <TextInput
          testID={testID}
          accessibilityLabel={label}
          style={[s.input, mono ? type.mono : type.body, input.multiline && s.inputMultiText]}
          placeholderTextColor={c.inkFaint}
          autoCorrect={false}
          secureTextEntry={secure && !shown}
          cursorColor={c.brand}
          selectionColor={c.brandLine}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
        />
        {secure ? (
          <Pressable
            testID={`${testID}-reveal`}
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Hide password' : 'Show password'}
            hitSlop={10}
            onPress={() => setShown((v) => !v)}
            style={s.inputAccessory}
          >
            {shown ? (
              <EyeOffIcon color={c.inkMuted} size={20} />
            ) : (
              <EyeIcon color={c.inkMuted} size={20} />
            )}
          </Pressable>
        ) : null}
        {right ? <View style={s.inputAccessory}>{right}</View> : null}
      </View>
      {error ? (
        <T v="caption" ink="danger">
          {error}
        </T>
      ) : hint ? (
        typeof hint === 'string' ? (
          <T v="caption" ink="muted">
            {hint}
          </T>
        ) : (
          hint
        )
      ) : null}
    </View>
  );
}

export function SearchField({
  value,
  onChangeText,
  testID,
  placeholder = 'Search',
  icon,
}: {
  value: string;
  onChangeText: (text: string) => void;
  testID?: string;
  placeholder?: string;
  icon: (color: string) => ReactNode;
}) {
  const s = useKit();
  const c = useColors();
  return (
    <View style={s.search}>
      {icon(c.inkMuted)}
      <TextInput
        testID={testID}
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={c.inkFaint}
        value={value}
        onChangeText={onChangeText}
        style={[type.body, s.searchInput]}
        autoCorrect={false}
        autoCapitalize="none"
        cursorColor={c.brand}
        importantForAutofill="no"
      />
    </View>
  );
}

// ---- Feedback ----

export type Tone = 'info' | 'caution' | 'danger' | 'success';

/** The testID is on the message text, so a test reads exactly what the user reads. */
export function Banner({
  tone = 'info',
  title,
  children,
  testID,
  action,
}: {
  tone?: Tone;
  title?: string;
  children: ReactNode;
  testID?: string;
  action?: { label: string; onPress: () => void; testID?: string };
}) {
  const s = useKit();
  const c = useColors();
  const palette = {
    info: { bg: c.brandWash, line: c.brandLine, fg: c.brandText, ink: 'ink' as Ink },
    caution: { bg: c.cautionWash, line: c.cautionLine, fg: c.caution, ink: 'caution' as Ink },
    danger: { bg: c.dangerWash, line: c.dangerLine, fg: c.danger, ink: 'danger' as Ink },
    success: { bg: c.successWash, line: c.successLine, fg: c.success, ink: 'ink' as Ink },
  }[tone];
  const Icon =
    tone === 'danger'
      ? AlertIcon
      : tone === 'caution'
        ? WarningIcon
        : tone === 'success'
          ? CheckIcon
          : InfoIcon;
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      style={[s.banner, { backgroundColor: palette.bg, borderColor: palette.line }]}
    >
      <Icon color={palette.fg} size={20} />
      <View style={s.bannerBody}>
        {title ? (
          <T v="smallStrong" ink={palette.ink}>
            {title}
          </T>
        ) : null}
        <T v="small" ink={palette.ink} testID={testID}>
          {children}
        </T>
        {action ? (
          <View style={s.bannerAction}>
            <Link
              title={action.label}
              onPress={action.onPress}
              {...(action.testID ? { testID: action.testID } : {})}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function Badge({ label, tone = 'info' }: { label: string; tone?: Tone | 'neutral' }) {
  const s = useKit();
  const c = useColors();
  const colors = {
    info: [c.brandSoft, c.brandStrong],
    caution: [c.cautionWash, c.cautionStrong],
    danger: [c.dangerWash, c.danger],
    success: [c.successWash, c.success],
    neutral: [c.subtle, c.inkMuted],
  }[tone];
  return (
    <View style={[s.badge, { backgroundColor: colors[0] }]}>
      <Text style={[type.caption, { color: colors[1] }]}>{label}</Text>
    </View>
  );
}

export function Spinner({ label }: { label?: string }) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xxl }}>
      <ActivityIndicator color={c.brand} size="large" />
      {label ? (
        <T v="small" ink="muted">
          {label}
        </T>
      ) : null}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: (color: string) => ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  const s = useKit();
  const c = useColors();
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>{icon(c.brandText)}</View>
      <T v="subheading" center>
        {title}
      </T>
      {body ? (
        <T v="small" ink="muted" center>
          {body}
        </T>
      ) : null}
      {action}
    </View>
  );
}

// ---- Cards, sections and rows ----

export function Card({
  children,
  style,
  testID,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const s = useKit();
  return (
    <View testID={testID} style={[s.card, style]}>
      {children}
    </View>
  );
}

/** A titled group of rows on one card, with hairlines between them. */
export function Section({
  title,
  footer,
  children,
}: {
  title?: string;
  footer?: string;
  children: ReactNode;
}) {
  const s = useKit();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={s.section}>
      {title ? (
        <T v="eyebrow" ink="muted" style={s.sectionTitle}>
          {title.toUpperCase()}
        </T>
      ) : null}
      <View style={s.sectionCard}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={s.hairline} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer ? (
        <T v="caption" ink="muted" style={s.sectionFooter}>
          {footer}
        </T>
      ) : null}
    </View>
  );
}

export function Row({
  icon,
  title,
  subtitle,
  value,
  onPress,
  testID,
  chevron,
  right,
  destructive = false,
  tint,
}: {
  icon?: (color: string) => ReactNode;
  title: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  testID?: string;
  chevron?: boolean;
  right?: ReactNode;
  destructive?: boolean;
  tint?: 'brand' | 'danger' | 'success' | 'caution' | 'neutral';
}) {
  const s = useKit();
  const c = useColors();
  const tileColors: readonly [string, string] = {
    brand: [c.brandTint, c.brandText] as const,
    danger: [c.dangerWash, c.danger] as const,
    success: [c.successWash, c.success] as const,
    caution: [c.cautionWash, c.caution] as const,
    neutral: [c.subtle, c.inkSecondary] as const,
  }[tint ?? (destructive ? 'danger' : 'brand')];
  const content = (
    <>
      {icon ? (
        <View style={[s.rowIcon, { backgroundColor: tileColors[0] }]}>{icon(tileColors[1])}</View>
      ) : null}
      <View style={s.fill}>
        <T v="bodyStrong" ink={destructive ? 'danger' : 'ink'} numberOfLines={1}>
          {title}
        </T>
        {subtitle ? (
          <T v="small" ink="muted" numberOfLines={2}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {value ? (
        <T v="small" ink="muted" numberOfLines={1} style={s.rowValue}>
          {value}
        </T>
      ) : null}
      {right}
      {(chevron ?? onPress) ? <ChevronRightIcon color={c.inkFaint} size={18} /> : null}
    </>
  );
  if (!onPress)
    return (
      <View testID={testID} style={s.row}>
        {content}
      </View>
    );
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && s.rowPressed]}
    >
      {content}
    </Pressable>
  );
}

export function Toggle({
  value,
  onValueChange,
  testID,
  disabled = false,
  label,
}: {
  value: boolean;
  onValueChange: (v: boolean) => void;
  testID?: string;
  disabled?: boolean;
  label: string;
}) {
  const c = useColors();
  return (
    <Switch
      testID={testID}
      accessibilityLabel={label}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      trackColor={{ false: c.lineStrong, true: c.brand }}
      thumbColor="#ffffff"
    />
  );
}

export function Chip({
  label,
  selected,
  onPress,
  testID,
  icon,
  count,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
  icon?: (color: string) => ReactNode;
  count?: number;
}) {
  const s = useKit();
  const c = useColors();
  const fg = selected ? c.onBrand : c.inkSecondary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [s.chip, selected && s.chipOn, pressed && s.pressed]}
    >
      {icon ? icon(fg) : null}
      <Text style={[type.smallStrong, { color: fg }]}>{label}</Text>
      {count !== undefined ? (
        <Text style={[type.caption, { color: selected ? c.brandSoft : c.inkFaint }]}>{count}</Text>
      ) : null}
    </Pressable>
  );
}

export function Segmented<V extends string>({
  options,
  value,
  onChange,
  testID,
}: {
  options: readonly { value: V; label: string }[];
  value: V;
  onChange: (v: V) => void;
  testID?: string;
}) {
  const s = useKit();
  const c = useColors();
  return (
    <View testID={testID} style={s.segmented} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={testID ? `${testID}-${o.value}` : undefined}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[s.segment, on && s.segmentOn]}
          >
            <Text style={[type.smallStrong, { color: on ? c.ink : c.inkMuted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The square tile beside an item: a login's initial, or the note icon (as on the web). */
export function ItemAvatar({
  title,
  kind,
  size = 40,
}: {
  title: string;
  kind: 'login' | 'note';
  size?: number;
}) {
  const s = useKit();
  const c = useColors();
  const radiusFor = Math.round(size * 0.28);
  if (kind === 'note')
    return (
      <View style={[s.avatarNote, { width: size, height: size, borderRadius: radiusFor }]}>
        <NoteIcon color={c.brandText} size={Math.round(size * 0.5)} />
      </View>
    );
  const initial = title.trim().charAt(0).toUpperCase();
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: radiusFor }]}>
      {initial ? (
        <Text
          style={[
            type.bodyStrong,
            {
              color: c.inkSecondary,
              fontSize: Math.round(size * 0.42),
              lineHeight: Math.round(size * 0.55),
            },
          ]}
        >
          {initial}
        </Text>
      ) : (
        <KeyIcon color={c.inkSecondary} size={Math.round(size * 0.5)} />
      )}
    </View>
  );
}

// ---- Password strength ----

export type Strength = 'too_short' | 'weak' | 'fair' | 'strong';

export function StrengthMeter({ strength, testID }: { strength: Strength; testID?: string }) {
  const s = useKit();
  const c = useColors();
  const level = { too_short: 0, weak: 1, fair: 2, strong: 3 }[strength];
  const color = [c.lineStrong, c.danger, c.caution, c.success][level] ?? c.lineStrong;
  const label = { too_short: 'Too short', weak: 'Weak', fair: 'Fair', strong: 'Strong' }[strength];
  return (
    <View style={s.strength}>
      <View style={s.strengthBars}>
        {[1, 2, 3].map((i) => (
          <View key={i} style={[s.strengthBar, { backgroundColor: i <= level ? color : c.line }]} />
        ))}
      </View>
      <Text testID={testID} style={[type.caption, { color: level === 0 ? c.inkMuted : color }]}>
        {label}
      </Text>
    </View>
  );
}

// ---- Slider ----

export function Slider({
  value,
  min,
  max,
  onChange,
  testID,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  testID?: string;
  label: string;
}) {
  const s = useKit();
  const width = useRef(0);
  const start = useRef(0);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const fraction = (value - min) / (max - min);
  const pick = (x: number) => {
    if (width.current <= 0) return;
    const f = Math.min(1, Math.max(0, x / width.current));
    const next = Math.round(min + f * (max - min));
    if (next !== latest.current.value) latest.current.onChange(next);
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          start.current = e.nativeEvent.locationX;
          pick(e.nativeEvent.locationX);
        },
        onPanResponderMove: (_e, g) => {
          pick(start.current + g.dx);
        },
      }),
    // pick reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [min, max],
  );
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'increment') onChange(Math.min(max, value + 1));
        if (e.nativeEvent.actionName === 'decrement') onChange(Math.max(min, value - 1));
      }}
      style={s.slider}
      onLayout={(e: LayoutChangeEvent) => {
        width.current = e.nativeEvent.layout.width;
      }}
      {...responder.panHandlers}
    >
      <View style={s.sliderTrack} pointerEvents="none">
        <View style={[s.sliderFill, { width: `${String(fraction * 100)}%` }]} />
      </View>
      <View pointerEvents="none" style={[s.sliderThumb, { left: `${String(fraction * 100)}%` }]} />
    </View>
  );
}

// ---- Sheets ----

/** A bottom sheet over a scrim. Closing by the back button or a tap on the scrim. */
export function Sheet({
  visible,
  onClose,
  title,
  children,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  testID?: string;
}) {
  const s = useKit();
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) setMounted(true);
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 260 : 180,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
    if (visible) return;
    // Unmounted by a timer, not by the animation's end callback, which may never arrive (with
    // system animations off, or when interrupted): a closed sheet must never stay mounted as an
    // invisible window over the screen, catching every touch.
    const timer = setTimeout(() => setMounted(false), 220);
    return () => clearTimeout(timer);
  }, [visible, progress]);

  if (!mounted) return null;
  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      animationType="none"
    >
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <KeyboardAvoidingView behavior="height" style={s.sheetWrap} pointerEvents="box-none">
        <Animated.View
          testID={testID}
          style={[
            s.sheet,
            { paddingBottom: space.xl + insets.bottom },
            {
              transform: [
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [480, 0] }) },
              ],
            },
          ]}
        >
          <View style={s.grabber} />
          {title ? (
            <T v="heading" style={s.sheetTitle} header>
              {title}
            </T>
          ) : null}
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export interface SheetAction {
  readonly label: string;
  readonly icon?: (color: string) => ReactNode;
  readonly onPress: () => void;
  readonly destructive?: boolean;
  readonly testID?: string;
  readonly subtitle?: string;
}

export function ActionSheet({
  visible,
  onClose,
  title,
  actions,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  actions: readonly SheetAction[];
}) {
  return (
    <Sheet visible={visible} onClose={onClose} {...(title ? { title } : {})}>
      <Section>
        {actions.map((a) => (
          <Row
            key={a.label}
            title={a.label}
            {...(a.subtitle ? { subtitle: a.subtitle } : {})}
            {...(a.icon ? { icon: a.icon } : {})}
            {...(a.testID ? { testID: a.testID } : {})}
            destructive={a.destructive ?? false}
            chevron={false}
            onPress={() => {
              onClose();
              a.onPress();
            }}
          />
        ))}
      </Section>
    </Sheet>
  );
}

// ---- Toasts ----

interface ToastState {
  readonly id: number;
  readonly message: string;
  readonly tone: Tone;
}

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => undefined);

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const s = useKit();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastState | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const show = useCallback(
    (message: string, tone: Tone = 'info') => {
      seq.current += 1;
      setToast({ id: seq.current, message, tone });
      anim.setValue(0);
      Animated.spring(anim, {
        toValue: 1,
        useNativeDriver: true,
        friction: 8,
        tension: 80,
      }).start();
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
          setToast(null);
        });
      }, 2600);
    },
    [anim],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[
            s.toast,
            { bottom: insets.bottom + 92 },
            {
              opacity: anim,
              transform: [
                { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
              ],
            },
          ]}
        >
          {toast.tone === 'danger' ? (
            <AlertIcon color={c.dangerStrong} size={18} />
          ) : (
            <CheckIcon color="#b8f5d0" size={18} />
          )}
          <Text testID="toast" style={[type.smallStrong, s.toastText]}>
            {toast.message}
          </Text>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

// ---- Styles ----

const useKit = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    screen: { flex: 1, backgroundColor: c.canvas },
    body: { gap: space.lg },
    padded: { paddingHorizontal: space.xl, paddingTop: space.md },
    footer: {
      paddingHorizontal: space.xl,
      paddingTop: space.md,
      gap: space.sm,
      backgroundColor: c.canvas,
      borderTopColor: c.lineSoft,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: space.sm,
      paddingBottom: space.xs,
      backgroundColor: c.canvas,
    },
    topSide: { minWidth: 88, flexDirection: 'row', alignItems: 'center' },
    topRight: { justifyContent: 'flex-end', gap: space.xs },
    topTitle: { flex: 1, textAlign: 'center' },
    largeTitle: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: space.md,
      paddingTop: space.sm,
    },
    subtitle: { marginTop: 2 },
    titleRight: { flexDirection: 'row', gap: space.xs, alignItems: 'center', paddingTop: 2 },
    pressed: { opacity: 0.55 },
    disabled: { opacity: 0.45 },
    button: {
      minHeight: 50,
      borderRadius: radius.control,
      paddingHorizontal: space.xl,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
    },
    buttonLg: { minHeight: 56, borderRadius: 16 },
    buttonSm: { minHeight: 38, paddingHorizontal: space.md, borderRadius: 10 },
    buttonPressed: { transform: [{ scale: 0.985 }], opacity: 0.9 },
    primary: {
      backgroundColor: c.brand,
      shadowColor: c.brand,
      shadowOpacity: 0.35,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 3,
    },
    secondary: { backgroundColor: c.surface, borderColor: c.lineStrong, borderWidth: 1 },
    ghost: { backgroundColor: 'transparent' },
    danger: { backgroundColor: c.danger },
    dangerSoft: { backgroundColor: c.dangerWash },
    iconButton: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconSoft: { backgroundColor: c.brandSoft },
    iconBrand: { backgroundColor: c.brand },
    field: { gap: 6 },
    inputBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.surface,
      borderColor: c.lineInput,
      borderWidth: 1,
      borderRadius: radius.control,
      minHeight: 52,
    },
    inputMulti: { alignItems: 'flex-start', minHeight: 120 },
    inputFocused: { borderColor: c.brand, borderWidth: 1.5 },
    inputError: { borderColor: c.danger },
    input: { flex: 1, color: c.ink, paddingHorizontal: 14, paddingVertical: 12 },
    inputMultiText: { textAlignVertical: 'top', minHeight: 116 },
    inputAccessory: { paddingHorizontal: 12, alignSelf: 'stretch', justifyContent: 'center' },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      backgroundColor: c.subtle,
      borderRadius: radius.control,
      paddingHorizontal: 14,
      minHeight: 46,
    },
    searchInput: { flex: 1, color: c.ink, paddingVertical: 8 },
    banner: {
      flexDirection: 'row',
      gap: space.md,
      borderRadius: radius.row,
      borderWidth: 1,
      padding: 14,
      alignItems: 'flex-start',
    },
    bannerBody: { flex: 1, gap: 2 },
    bannerAction: { marginTop: space.sm },
    badge: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3 },
    empty: {
      alignItems: 'center',
      gap: space.sm,
      paddingVertical: space.xxxl,
      paddingHorizontal: space.xl,
    },
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: 20,
      backgroundColor: c.brandTint,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: space.sm,
    },
    card: {
      backgroundColor: c.surface,
      borderRadius: radius.card,
      borderColor: c.line,
      borderWidth: 1,
      padding: space.lg,
      gap: space.md,
    },
    section: { gap: space.sm },
    sectionTitle: { paddingHorizontal: space.xs },
    sectionCard: {
      backgroundColor: c.surface,
      borderRadius: radius.card,
      borderColor: c.line,
      borderWidth: 1,
      overflow: 'hidden',
    },
    sectionFooter: { paddingHorizontal: space.xs },
    hairline: { height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginLeft: 60 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      paddingHorizontal: space.lg,
      paddingVertical: 13,
      minHeight: 58,
    },
    rowPressed: { backgroundColor: c.hover },
    rowIcon: {
      width: 32,
      height: 32,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowValue: { maxWidth: '45%' },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      height: 36,
      borderRadius: radius.pill,
      backgroundColor: c.surface,
      borderColor: c.line,
      borderWidth: 1,
    },
    chipOn: { backgroundColor: c.brand, borderColor: c.brand },
    segmented: {
      flexDirection: 'row',
      backgroundColor: c.subtle,
      borderRadius: radius.control,
      padding: 3,
    },
    segment: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      height: 38,
      borderRadius: 10,
    },
    segmentOn: {
      backgroundColor: c.raised,
      shadowColor: c.shadow,
      shadowOpacity: 0.12,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    avatar: {
      backgroundColor: c.avatar,
      borderColor: c.avatarLine,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarNote: { backgroundColor: c.brandTint, alignItems: 'center', justifyContent: 'center' },
    strength: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    strengthBars: { flexDirection: 'row', gap: 4, flex: 1 },
    strengthBar: { flex: 1, height: 5, borderRadius: 3 },
    slider: { height: 36, justifyContent: 'center' },
    sliderTrack: { height: 6, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden' },
    sliderFill: { height: 6, backgroundColor: c.brand },
    sliderThumb: {
      position: 'absolute',
      width: 26,
      height: 26,
      marginLeft: -13,
      borderRadius: 13,
      backgroundColor: '#ffffff',
      borderColor: c.brand,
      borderWidth: 2,
      shadowColor: c.shadow,
      shadowOpacity: 0.2,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 },
      elevation: 3,
    },
    scrim: { backgroundColor: c.scrim },
    sheetWrap: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: c.canvas,
      borderTopLeftRadius: radius.sheet,
      borderTopRightRadius: radius.sheet,
      paddingHorizontal: space.xl,
      paddingTop: space.sm,
      gap: space.lg,
    },
    grabber: {
      alignSelf: 'center',
      width: 40,
      height: 5,
      borderRadius: 3,
      backgroundColor: c.lineStrong,
      marginBottom: space.xs,
    },
    sheetTitle: { marginTop: -space.xs },
    toast: {
      position: 'absolute',
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      backgroundColor: '#24232d',
      borderRadius: radius.pill,
      paddingHorizontal: 18,
      paddingVertical: 12,
      maxWidth: '88%',
      shadowColor: '#000',
      shadowOpacity: 0.25,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 8,
    },
    toastText: { color: '#ffffff', flexShrink: 1 },
  }),
);
