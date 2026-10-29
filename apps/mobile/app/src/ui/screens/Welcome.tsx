import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { LockIcon, LogoMark, ShieldIcon } from '../icons';
import { Button } from '../kit';
import { font, themed, type, useColors, useScheme } from '../theme';

/**
 * The first screen: the approved welcome film (docs/mobile/design/welcome-film). The keyhole
 * draws itself on Ruvee violet and opens like an aperture onto the app; the title sets in word by
 * word; a scan line passes down a vault list and each password locks into ciphertext; then one
 * action and one link. Timing and curves are the film's (`scene-welcome.js.txt`), as functions
 * of t in seconds.
 *
 * Everything that moves on screen runs on the native driver: each curve is sampled into an
 * interpolation of one clock. Only the violet cover's keyhole (the first 2.5 s) is drawn frame by
 * frame in SVG. The list is illustration: fictional rows, nothing read from or written to a vault.
 * With "reduce motion" on, or when the screen comes back in the same process, it shows the
 * settled frame at once.
 */

// ---- The film's curves ----

const C01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const SEG = (t: number, a: number, b: number) => C01((t - a) / (b - a));
const LERP = (a: number, b: number, p: number) => a + (b - a) * p;
const EO = (x: number) => 1 - Math.pow(1 - C01(x), 3);
const EIO = (x: number) => {
  const c = C01(x);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};
/** Damped spring step response after x seconds; z near 0.8 settles with no visible bounce. */
function SPR(x: number, z: number, w: number): number {
  if (x <= 0) return 0;
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + ((z * w) / wd) * Math.sin(wd * x));
}

const T = {
  ring: -0.2,
  stem: 0.5,
  dip: 1.2,
  open: 1.4,
  zoom: 1.56,
  zoomEnd: 2.5,
  brand: 2.15,
  eyebrow: 2.3,
  title: 2.4,
  sub: 2.9,
  scan: 3.35,
  scanDur: 1.15,
  foot: 4.45,
  cta: 4.75,
  idle: 5.6,
  idleStep: 0.9,
};
/** The clock runs to here; everything has settled by then. */
const END = 6.2;

/** The brand mark's keyhole at 5x: ring r25 stroke 13, stem 30 long. */
const K = { r: 25, sw: 13, stem: 30 };
const RING_LENGTH = 2 * Math.PI * K.r;

const ROWS = [
  { initial: 'G', name: 'github.com', user: 'alex@example.com', hex: 'a7f3 9c41 d86b' },
  { initial: 'H', name: 'Home Wi-Fi', user: 'Router admin', hex: '0e52 b7c9 13fa' },
  { initial: 'W', name: 'Work email', user: 'alex@company.example', hex: '6d1b e84f 2a90' },
];
const ROW_H = 64;
const LIST_H = ROWS.length * ROW_H;
const HEXCH = '0123456789abcdef';
/** Room for 14 JetBrains Mono characters at 13 px. */
const HEX_W = 112;
const HOST = 'vault.example.com';
const TITLE = 'Your passwords, on your server.'.split(' ');

/** Ciphertext that keeps re-keying, one character at a time, once settled. */
function hexAt(r: number, t: number): string {
  const base = (ROWS[r]?.hex ?? '').split('');
  if (t < T.idle) return base.join('');
  const n = Math.floor((t - T.idle) / T.idleStep);
  for (let k = 0; k <= n; k++) {
    if (k % 3 !== r) continue;
    const pos = [0, 1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13][(k * 5 + r) % 12] ?? 0;
    const rolling = k === n && t - T.idle - k * T.idleStep < 0.25;
    const v = rolling ? Math.floor(t * 16) : k * 7 + r * 3 + pos;
    base[pos] = HEXCH[(HEXCH.indexOf(base[pos] ?? '0') + v + 5) % 16] ?? '0';
  }
  return base.join('');
}

/** When the scan line crosses row i's middle. */
function crossing(i: number): number {
  const mid = (i * ROW_H + ROW_H / 2 + 34) / (LIST_H + 2);
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    if (EIO(m) < mid) lo = m;
    else hi = m;
  }
  return T.scan + lo * T.scanDur;
}
const CROSS = ROWS.map((_r, i) => crossing(i));

/** The row's text at t: settling from a scramble into its ciphertext as the line passes. */
function rowHex(i: number, t: number): string {
  const tc = CROSS[i] ?? 0;
  const scr = SEG(t, tc, tc + 0.35);
  const txt = hexAt(i, t);
  if (scr >= 1) return txt;
  const settled = Math.floor(scr * txt.length);
  return txt
    .split('')
    .map((c, j) =>
      c === ' ' || j < settled ? c : (HEXCH[(Math.floor(t * 30) + j * 5 + i) % 16] ?? c),
    )
    .join('');
}

/** The keyhole's outer silhouette (ring and stem as one shape), centred on (cx, cy), scaled. */
function keyhole(cx: number, cy: number, s: number): string {
  const R = (K.r + K.sw / 2) * s;
  const w = (K.sw / 2) * s;
  const y0 = Math.sqrt(R * R - w * w);
  const yb = (K.r + K.stem) * s;
  return `M${cx + w} ${cy + y0}A${R} ${R} 0 1 0 ${cx - w} ${cy + y0}L${cx - w} ${cy + yb}A${w} ${w} 0 0 0 ${cx + w} ${cy + yb}Z`;
}

// ---- Sampling the film onto the native driver ----

function track(clock: Animated.Value, a: number, b: number, f: (t: number) => number) {
  const n = Math.max(2, Math.ceil((b - a) * 45));
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = a + ((b - a) * i) / n;
    inputRange.push(t);
    outputRange.push(f(t));
  }
  return clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

/** Fades in over 0.35 s and rises `d` pixels on a spring (z 0.85), from t0. */
function rise(clock: Animated.Value, t0: number, d: number) {
  return {
    opacity: track(clock, t0, t0 + 0.35, (t) => EO(SEG(t, t0, t0 + 0.35))),
    transform: [{ translateY: track(clock, t0, t0 + 1.2, (t) => (1 - SPR(t - t0, 0.85, 12)) * d) }],
  };
}

/** The film plays once per process; coming back to this screen shows the settled frame. */
let played = false;

type Phase = 'checking' | 'film' | 'settled';

export function WelcomeScreen({
  onLogIn,
  onCreate,
  footer,
}: {
  onLogIn: () => void;
  onCreate: () => void;
  footer?: ReactNode;
}) {
  const s = useStyles();
  const c = useColors();
  const scheme = useScheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  // The screen's own size: with edge-to-edge drawing the window height can leave out the
  // navigation bar, and the cover must reach every edge.
  const [size, setSize] = useState({ width: window.width, height: window.height });
  const W = size.width;
  const H = size.height;
  const kx = W / 2;
  const ky = H / 2 - 40;

  const clock = useRef(new Animated.Value(0)).current;
  const [phase, setPhase] = useState<Phase>(played ? 'settled' : 'checking');
  /** Film time for the cover, while it is drawn frame by frame. */
  const [coverT, setCoverT] = useState(played ? T.zoomEnd : 0);
  const [hex, setHex] = useState(() => ROWS.map((r) => r.hex));
  const start = useRef(0);

  useEffect(() => {
    if (phase !== 'checking') return;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (reduce) => {
        if (!cancelled) setPhase(reduce ? 'settled' : 'film');
      },
      () => {
        if (!cancelled) setPhase('film');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [phase]);

  // The clock and the cover's frames.
  useEffect(() => {
    if (phase === 'settled') {
      played = true;
      clock.setValue(END);
      setCoverT(T.zoomEnd);
      return;
    }
    if (phase !== 'film') return;
    played = true;
    start.current = Date.now();
    Animated.timing(clock, {
      toValue: END,
      duration: END * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    let frame = 0;
    const tick = () => {
      const t = (Date.now() - start.current) / 1000;
      setCoverT(t);
      if (t < T.zoomEnd) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      clock.stopAnimation();
    };
  }, [phase, clock]);

  // The ciphertext: scrambled as the line passes, then one character re-keys now and then.
  useEffect(() => {
    if (phase !== 'film') return;
    const timer = setInterval(() => {
      const t = (Date.now() - start.current) / 1000;
      const next = ROWS.map((_r, i) => rowHex(i, t));
      setHex((old) => (old.every((h, i) => h === next[i]) ? old : next));
    }, 40);
    return () => clearInterval(timer);
  }, [phase]);

  const motion = useMemo(
    () => ({
      app: track(clock, T.open, T.zoomEnd + 0.4, (t) =>
        LERP(1.08, 1, EO(SEG(t, T.open, T.zoomEnd + 0.4))),
      ),
      brand: rise(clock, T.brand, -10),
      eyebrow: rise(clock, T.eyebrow, 12),
      words: TITLE.map((_w, i) => rise(clock, T.title + i * 0.06, 18)),
      sub: rise(clock, T.sub, 14),
      scan: {
        opacity: track(
          clock,
          T.scan - 0.1,
          T.scan + T.scanDur + 0.25,
          (t) =>
            SEG(t, T.scan - 0.1, T.scan + 0.1) *
            (1 - SEG(t, T.scan + T.scanDur, T.scan + T.scanDur + 0.25)),
        ),
        transform: [
          {
            translateY: track(clock, T.scan, T.scan + T.scanDur, (t) =>
              LERP(-36, LIST_H - 34, EIO(SEG(t, T.scan, T.scan + T.scanDur))),
            ),
          },
        ],
      },
      rows: CROSS.map((tc) => ({
        dots: {
          opacity: track(clock, tc - 0.05, tc + 0.15, (t) => 1 - EO(SEG(t, tc - 0.05, tc + 0.15))),
          transform: [
            {
              scale: track(clock, tc - 0.05, tc + 0.15, (t) =>
                LERP(1, 0.8, EO(SEG(t, tc - 0.05, tc + 0.15))),
              ),
            },
          ],
        },
        hex: { opacity: track(clock, tc, tc + 0.15, (t) => EO(SEG(t, tc, tc + 0.15))) },
        lock: {
          opacity: track(clock, tc + 0.2, tc + 0.3, (t) => SEG(t, tc + 0.2, tc + 0.3)),
          transform: [
            {
              scale: track(clock, tc + 0.2, tc + 1, (t) =>
                t < tc + 0.2 ? 0.6 : LERP(0.6, 1, SPR(t - (tc + 0.2), 0.7, 16)),
              ),
            },
          ],
        },
      })),
      foot: [0, 1, 2].map((i) => rise(clock, T.foot + i * 0.06, 8)),
      button: rise(clock, T.cta, 20),
      link: rise(clock, T.cta + 0.07, 16),
    }),
    [clock],
  );

  const showCover = phase !== 'settled' && coverT < T.zoomEnd;
  const t = coverT;
  const dip = 1 - 0.05 * Math.sin(Math.PI * SEG(t, T.dip, T.open + 0.1));
  const fillIn = EO(SEG(t, T.open, T.zoom));
  const zoom = Math.exp(Math.log(48) * EIO(SEG(t, T.zoom, T.zoomEnd)));
  const holeScale = t < T.open ? 0 : LERP(0.4, 1, fillIn) * zoom;
  const ringDraw = EIO(SEG(t, T.ring, T.ring + 0.85));
  const stemDraw = EO(SEG(t, T.stem, T.stem + 0.3));

  return (
    <View
      style={s.root}
      testID="welcome"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width !== size.width || height !== size.height) setSize({ width, height });
      }}
    >
      <StatusBar barStyle={showCover || scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <Animated.View
        style={[s.fill, { transformOrigin: [kx, ky, 0], transform: [{ scale: motion.app }] }]}
      >
        <View style={[s.top, { paddingTop: insets.top + 8 }]}>
          <Animated.View style={[s.brand, motion.brand]}>
            <LogoMark size={26} />
            <Text style={s.word}>ruvee</Text>
          </Animated.View>
          <View style={s.head}>
            <Animated.Text style={[s.eyebrow, motion.eyebrow]}>
              SELF-HOSTED PASSWORD MANAGER
            </Animated.Text>
            <View
              style={s.title}
              accessible
              accessibilityRole="header"
              accessibilityLabel={TITLE.join(' ')}
            >
              {TITLE.map((w, i) => (
                <Animated.Text key={w + String(i)} style={[s.titleWord, motion.words[i]]}>
                  {w}
                </Animated.Text>
              ))}
            </View>
            <Animated.Text style={[s.sub, motion.sub]}>
              Your vault is encrypted on this phone. The server only ever sees ciphertext.
            </Animated.Text>
          </View>

          <View
            style={s.list}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {ROWS.map((r, i) => (
              <View key={r.name} style={s.row}>
                <View style={s.avatar}>
                  <Text style={s.initial}>{r.initial}</Text>
                </View>
                <View style={s.fill}>
                  <Text style={s.name} numberOfLines={1}>
                    {r.name}
                  </Text>
                  <Text style={s.user} numberOfLines={1}>
                    {r.user}
                  </Text>
                </View>
                <View style={s.secret}>
                  <Animated.View style={[s.dots, motion.rows[i]?.dots]}>
                    {Array.from({ length: 8 }, (_x, k) => (
                      <View key={k} style={s.dot} />
                    ))}
                  </Animated.View>
                  {/* Drawn in SVG: a changing text view would keep sending accessibility events,
                      and UiAutomator and other services would never see the screen idle. */}
                  <Animated.View style={[s.hex, motion.rows[i]?.hex]}>
                    <Svg width={HEX_W} height={20}>
                      <SvgText
                        x={HEX_W}
                        y={15}
                        textAnchor="end"
                        fontFamily={font.mono}
                        fontSize={13}
                        fill={c.brandText}
                      >
                        {hex[i]}
                      </SvgText>
                    </Svg>
                  </Animated.View>
                  <Animated.View style={[s.lock, motion.rows[i]?.lock]}>
                    <LockIcon color={c.brand} size={16} strokeWidth={2.2} />
                  </Animated.View>
                </View>
              </View>
            ))}
            <View style={s.foot}>
              <Animated.View style={motion.foot[0]}>
                <ShieldIcon color={c.brandText} size={18} strokeWidth={2} />
              </Animated.View>
              <Animated.Text style={[s.footText, motion.foot[1]]}>
                End-to-end encrypted
              </Animated.Text>
              <Animated.Text style={[s.host, motion.foot[2]]}>{HOST}</Animated.Text>
            </View>
            <Animated.View style={[s.scan, motion.scan]} pointerEvents="none">
              <Svg width="100%" height={36}>
                <Defs>
                  <LinearGradient id="scan" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={c.brand} stopOpacity={0} />
                    <Stop offset="1" stopColor={c.brand} stopOpacity={0.14} />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="34" fill="url(#scan)" />
                <Rect x="0" y="34" width="100%" height="2" fill={c.brand} />
              </Svg>
            </Animated.View>
          </View>
        </View>

        <View style={[s.cta, { bottom: insets.bottom + 30 + (footer ? 36 : 0) }]}>
          <Animated.View style={motion.button}>
            <Button testID="welcome-login" title="Log in" size="lg" onPress={onLogIn} />
          </Animated.View>
          <Animated.View style={motion.link}>
            <Pressable
              testID="welcome-create"
              accessibilityRole="button"
              accessibilityLabel="Create an account"
              onPress={onCreate}
              hitSlop={10}
              style={s.linkBox}
            >
              {({ pressed }) => (
                <Text style={[s.link, pressed && s.pressed]}>
                  New to Ruvee? <Text style={s.linkStrong}>Create an account</Text>
                </Text>
              )}
            </Pressable>
          </Animated.View>
        </View>
      </Animated.View>

      {footer}
      {showCover ? (
        <Svg
          style={StyleSheet.absoluteFill}
          width={W}
          height={H}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Path
            d={`M0 0H${W}V${H}H0Z${holeScale > 0 ? keyhole(kx, ky, holeScale) : ''}`}
            fill={c.cover}
            fillRule="evenodd"
          />
          <G
            transform={`translate(${kx} ${ky}) scale(${(dip * zoom).toFixed(4)})`}
            opacity={1 - SEG(t, T.open, T.zoom)}
          >
            <Path
              d={`M0 ${K.r}A${K.r} ${K.r} 0 1 1 0 ${-K.r}A${K.r} ${K.r} 0 1 1 0 ${K.r}`}
              stroke="#ffffff"
              strokeWidth={K.sw}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={[RING_LENGTH, RING_LENGTH]}
              strokeDashoffset={RING_LENGTH * (1 - ringDraw)}
              opacity={ringDraw > 0 ? 1 : 0}
            />
            <Path
              d={`M0 ${K.r}v${K.stem}`}
              stroke="#ffffff"
              strokeWidth={K.sw}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={[K.stem, K.stem]}
              strokeDashoffset={K.stem * (1 - stemDraw)}
              opacity={stemDraw > 0 ? 1 : 0}
            />
          </G>
        </Svg>
      ) : null}
      {phase === 'checking' ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: c.cover }]} />
      ) : null}
    </View>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    root: { flex: 1, backgroundColor: c.canvas, overflow: 'hidden' },
    top: { flex: 1 },
    brand: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 8,
      height: 30,
    },
    word: {
      fontFamily: font.bold,
      fontSize: 20,
      lineHeight: 26,
      letterSpacing: -0.4,
      color: c.ink,
    },
    head: { paddingHorizontal: 24, marginTop: 28 },
    eyebrow: { ...type.eyebrow, color: c.brandText },
    title: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
    titleWord: {
      fontFamily: font.extrabold,
      fontSize: 42,
      lineHeight: 46,
      letterSpacing: -1,
      color: c.ink,
      marginRight: 11,
    },
    sub: { ...type.body, color: c.inkMuted, marginTop: 12 },
    list: {
      marginTop: 32,
      marginHorizontal: 20,
      borderWidth: 1,
      borderColor: c.line,
      borderRadius: 18,
      backgroundColor: c.surface,
      overflow: 'hidden',
      shadowColor: c.shadow,
      shadowOpacity: 0.08,
      shadowRadius: 15,
      shadowOffset: { width: 0, height: 10 },
      elevation: 3,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      height: ROW_H,
      paddingHorizontal: 16,
      borderBottomWidth: 1,
      borderBottomColor: c.line,
    },
    avatar: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: c.avatar,
      borderWidth: 1,
      borderColor: c.avatarLine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    initial: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, color: c.inkSecondary },
    name: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22, color: c.ink },
    user: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: c.inkMuted },
    secret: { width: 128, height: 22 },
    dots: { position: 'absolute', right: 24, top: 7, flexDirection: 'row', gap: 4 },
    dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: c.inkFaint },
    hex: { position: 'absolute', right: 24, top: 1, width: HEX_W, height: 20 },
    lock: { position: 'absolute', right: 0, top: 3, width: 16, height: 16 },
    foot: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      height: 46,
      paddingHorizontal: 16,
      backgroundColor: c.brandWash,
    },
    footText: { fontFamily: font.semibold, fontSize: 14, lineHeight: 20, color: c.brandText },
    host: {
      marginLeft: 'auto',
      fontFamily: font.mono,
      fontSize: 12,
      lineHeight: 16,
      color: c.inkMuted,
    },
    scan: { position: 'absolute', left: 0, right: 0, top: 0, height: 36 },
    cta: { position: 'absolute', left: 24, right: 24 },
    linkBox: { marginTop: 16, alignSelf: 'center' },
    link: {
      fontFamily: font.regular,
      fontSize: 15,
      lineHeight: 20,
      color: c.inkMuted,
      textAlign: 'center',
    },
    linkStrong: { fontFamily: font.semibold, color: c.brandText },
    pressed: { opacity: 0.6 },
  }),
);
