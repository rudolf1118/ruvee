import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { clipboard } from '../../platform/clipboard';
import {
  entropyBits,
  generatePassword,
  GENERATOR_DEFAULTS,
  LENGTH_MAX,
  LENGTH_MIN,
  strengthOfBits,
  type GeneratorOptions,
} from '../../vault/generator';
import { CheckIcon, CopyIcon, RefreshIcon } from '../icons';
import {
  Button,
  HStack,
  Row,
  Screen,
  Section,
  Slider,
  Stack,
  StrengthMeter,
  T,
  Toggle,
  useToast,
} from '../kit';
import { radius, space, themed } from '../theme';
import { ColoredSecret } from './Item';

/** Options persist for the life of the process, so the tab and the editor's sheet agree. */
let remembered: GeneratorOptions = GENERATOR_DEFAULTS;

const TOGGLES: readonly {
  key: 'upper' | 'lower' | 'digits' | 'symbols';
  title: string;
  sample: string;
}[] = [
  { key: 'upper', title: 'Capital letters', sample: 'A–Z' },
  { key: 'lower', title: 'Small letters', sample: 'a–z' },
  { key: 'digits', title: 'Digits', sample: '0–9' },
  { key: 'symbols', title: 'Symbols', sample: '!@#' },
];

/** The generator itself: shown as a tab, and in a sheet from the item editor (`onUse`). */
export function GeneratorPanel({ onUse }: { onUse?: (password: string) => void }) {
  const s = useStyles();
  const toast = useToast();
  const [options, setOptions] = useState<GeneratorOptions>(remembered);
  const [value, setValue] = useState(() => generatePassword(remembered));

  const change = useCallback((next: GeneratorOptions) => {
    // Never all four off: the last one stays on.
    const any = next.upper || next.lower || next.digits || next.symbols;
    const fixed = any ? next : { ...next, lower: true };
    remembered = fixed;
    setOptions(fixed);
    setValue(generatePassword(fixed));
  }, []);

  // A generated value is not kept once the panel goes away.
  useEffect(() => () => setValue(''), []);

  const bits = entropyBits(options);
  return (
    <Stack gap={space.lg}>
      <View style={s.display}>
        <View style={s.valueBox}>
          <ColoredSecret value={value} testID="generator-value" large />
        </View>
        <View style={s.meter}>
          <View style={s.fill}>
            <StrengthMeter strength={strengthOfBits(bits)} />
          </View>
          <T v="caption" ink="muted">
            {String(bits)} bits
          </T>
        </View>
        <HStack gap={space.sm}>
          <Button
            testID="generator-refresh"
            title="New"
            kind="secondary"
            style={s.fill}
            icon={(col) => <RefreshIcon color={col} size={18} />}
            onPress={() => setValue(generatePassword(options))}
          />
          {onUse ? (
            <Button
              testID="generator-use"
              title="Use"
              style={s.fill}
              icon={(col) => <CheckIcon color={col} size={18} />}
              onPress={() => onUse(value)}
            />
          ) : (
            <Button
              testID="generator-copy"
              title="Copy"
              style={s.fill}
              icon={(col) => <CopyIcon color={col} size={18} />}
              onPress={() => {
                clipboard.copy(value);
                toast('Password copied · clears in 30 s');
              }}
            />
          )}
        </HStack>
      </View>

      <Section title="Length">
        <View style={s.lengthRow}>
          <View style={s.lengthHead}>
            <T v="bodyStrong">Characters</T>
            <T v="heading" ink="brand" testID="generator-length-value">
              {String(options.length)}
            </T>
          </View>
          <Slider
            testID="generator-length"
            label="Password length"
            value={options.length}
            min={LENGTH_MIN}
            max={LENGTH_MAX}
            onChange={(length) => change({ ...options, length })}
          />
        </View>
      </Section>

      <Section title="Characters">
        {TOGGLES.map((t) => (
          <Row
            key={t.key}
            title={t.title}
            value={t.sample}
            right={
              <Toggle
                testID={`generator-${t.key}`}
                label={t.title}
                value={options[t.key]}
                onValueChange={(v) => change({ ...options, [t.key]: v })}
              />
            }
          />
        ))}
        <Row
          title="Avoid look-alikes"
          subtitle="No l, I, 1, O, 0 and similar"
          right={
            <Toggle
              testID="generator-ambiguous"
              label="Avoid look-alikes"
              value={options.avoidAmbiguous}
              onValueChange={(v) => change({ ...options, avoidAmbiguous: v })}
            />
          }
        />
      </Section>
    </Stack>
  );
}

export function GeneratorScreen() {
  const insets = useSafeAreaInsets();
  return (
    <Screen topInset={false}>
      <View style={{ paddingTop: insets.top + space.md, gap: 4 }}>
        <T v="title" header>
          Generator
        </T>
        <T v="small" ink="muted">
          Strong, random passwords from this phone's secure random generator.
        </T>
      </View>
      <GeneratorPanel />
    </Screen>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    display: {
      backgroundColor: c.surface,
      borderRadius: radius.card,
      borderColor: c.line,
      borderWidth: 1,
      padding: space.lg,
      gap: space.lg,
    },
    valueBox: {
      backgroundColor: c.subtle,
      borderRadius: radius.control,
      paddingHorizontal: space.lg,
      paddingVertical: space.xl,
      minHeight: 96,
      justifyContent: 'center',
    },
    meter: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    lengthRow: { padding: space.lg, gap: space.sm },
    lengthHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  }),
);
