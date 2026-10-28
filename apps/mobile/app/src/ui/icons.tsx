import type { ReactNode } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * Line icons: the web app's set (apps/web/src/components/ui/icons.tsx), same paths on the same
 * 24-unit grid, plus a few the phone needs. Decorative: the control around one carries the label.
 */

export interface IconProps {
  readonly size?: number;
  readonly color: string;
  readonly strokeWidth?: number;
}

function Icon({
  size = 22,
  color,
  strokeWidth = 1.8,
  fill = 'none',
  children,
}: IconProps & { fill?: string; children: ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </Svg>
  );
}

export const GridIcon = (p: IconProps) => (
  <Icon {...p}>
    <Rect x="4" y="4" width="7" height="7" rx="1.5" />
    <Rect x="13" y="4" width="7" height="7" rx="1.5" />
    <Rect x="4" y="13" width="7" height="7" rx="1.5" />
    <Rect x="13" y="13" width="7" height="7" rx="1.5" />
  </Icon>
);

export const StarIcon = ({ filled = false, ...p }: IconProps & { filled?: boolean }) => (
  <Icon {...p} fill={filled ? p.color : 'none'}>
    <Path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.75 1-5.8L3.5 9.7l5.9-.9z" />
  </Icon>
);

export const KeyIcon = (p: IconProps) => (
  <Icon {...p}>
    <Circle cx="8" cy="15" r="4" />
    <Path d="m10.8 12.2 8.2-8.2M16 7l2.5 2.5M14 9l2 2" />
  </Icon>
);

export const NoteIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <Path d="M14 3v5h5M9 13h6M9 17h4" />
  </Icon>
);

export const PersonIcon = (p: IconProps) => (
  <Icon {...p}>
    <Circle cx="12" cy="8.5" r="3.5" />
    <Path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
  </Icon>
);

export const ShieldIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M12 3 5 6v5.5c0 4.4 2.9 8 7 9.5 4.1-1.5 7-5.1 7-9.5V6z" />
    <Path d="m9 12 2 2 4-4" />
  </Icon>
);

export const DiceIcon = (p: IconProps) => (
  <Icon {...p}>
    <Rect x="4" y="4" width="16" height="16" rx="3" />
    <Circle cx="9" cy="9" r="1" fill={p.color} />
    <Circle cx="15" cy="15" r="1" fill={p.color} />
    <Circle cx="15" cy="9" r="1" fill={p.color} />
    <Circle cx="9" cy="15" r="1" fill={p.color} />
  </Icon>
);

export const TrashIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </Icon>
);

export const SlidersIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <Circle cx="16" cy="7" r="2" />
    <Circle cx="10" cy="17" r="2" />
  </Icon>
);

export const LockIcon = (p: IconProps) => (
  <Icon {...p}>
    <Rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <Path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </Icon>
);

export const SearchIcon = (p: IconProps) => (
  <Icon strokeWidth={2} {...p}>
    <Circle cx="11" cy="11" r="7" />
    <Path d="m20 20-3.5-3.5" />
  </Icon>
);

export const ChevronRightIcon = (p: IconProps) => (
  <Icon strokeWidth={2} {...p}>
    <Path d="m9 6 6 6-6 6" />
  </Icon>
);

export const ChevronLeftIcon = (p: IconProps) => (
  <Icon strokeWidth={2.2} {...p}>
    <Path d="m15 6-6 6 6 6" />
  </Icon>
);

export const ChevronDownIcon = (p: IconProps) => (
  <Icon strokeWidth={2} {...p}>
    <Path d="m6 9 6 6 6-6" />
  </Icon>
);

export const PlusIcon = (p: IconProps) => (
  <Icon strokeWidth={2.2} {...p}>
    <Path d="M12 5v14M5 12h14" />
  </Icon>
);

export const PencilIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M4 20h4L19 9l-4-4L4 16z" />
    <Path d="m13.5 6.5 4 4" />
  </Icon>
);

export const CopyIcon = (p: IconProps) => (
  <Icon {...p}>
    <Rect x="8" y="8" width="12" height="12" rx="2" />
    <Path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Icon>
);

export const EyeIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <Circle cx="12" cy="12" r="3" />
  </Icon>
);

export const EyeOffIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M3 3l18 18" />
    <Path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5.2 0 8.5 4.6 9.5 6-.5.7-1.5 2.1-3 3.4M6.6 7.6C4.6 8.9 3.2 10.9 2.5 12c1 1.4 4.3 6 9.5 6 1.6 0 3-.4 4.2-1" />
    <Path d="M9.9 10a3 3 0 0 0 4.1 4.1" />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon strokeWidth={2.2} {...p}>
    <Path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);

export const InfoIcon = (p: IconProps) => (
  <Icon strokeWidth={2} {...p}>
    <Circle cx="12" cy="12" r="9" />
    <Path d="M12 11v5M12 7.8v.2" />
  </Icon>
);

export const AlertIcon = (p: IconProps) => (
  <Icon strokeWidth={2} {...p}>
    <Circle cx="12" cy="12" r="9" />
    <Path d="M12 7.5v5.5M12 16.2v.2" />
  </Icon>
);

export const CheckIcon = (p: IconProps) => (
  <Icon strokeWidth={2} {...p}>
    <Path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const CloudIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M7.5 18.5h9.5a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 9.6 4.5 4.5 0 0 0 7.5 18.5z" />
  </Icon>
);

export const CloudOffIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M3 3l18 18" />
    <Path d="M9.5 7.3A5.5 5.5 0 0 1 17.6 10.55a4 4 0 0 1 2.3 6.6M17 18.5H7.5a4.5 4.5 0 0 1-1.6-8.7" />
  </Icon>
);

export const RefreshIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M19.5 12a7.5 7.5 0 0 1-13 5.1M4.5 12a7.5 7.5 0 0 1 13-5.1" />
    <Path d="M17.5 3.5v3.4h-3.4M6.5 20.5v-3.4h3.4" />
  </Icon>
);

export const DevicesIcon = (p: IconProps) => (
  <Icon {...p}>
    <Rect x="3" y="5" width="13" height="10" rx="1.5" />
    <Path d="M7 19h5M9.5 15v4" />
    <Rect x="17" y="9" width="4.5" height="10" rx="1.2" />
  </Icon>
);

export const VaultIcon = (p: IconProps) => (
  <Icon {...p}>
    <Rect x="3.5" y="5" width="17" height="14" rx="2.5" />
    <Path d="M3.5 10h17" />
  </Icon>
);

export const PhoneIcon = (p: IconProps) => (
  <Icon {...p}>
    <Rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <Path d="M10.5 18.5h3" />
  </Icon>
);

export const GlobeIcon = (p: IconProps) => (
  <Icon {...p}>
    <Circle cx="12" cy="12" r="9" />
    <Path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
  </Icon>
);

export const PuzzleIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M10 4.5a2 2 0 0 1 4 0V6h3a1 1 0 0 1 1 1v3h1.5a2 2 0 0 1 0 4H18v3a1 1 0 0 1-1 1h-3v-1.5a2 2 0 0 0-4 0V18H7a1 1 0 0 1-1-1v-3h1.5a2 2 0 0 0 0-4H6V7a1 1 0 0 1 1-1h3z" />
  </Icon>
);

export const LogoutIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M14 4.5h3.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H14" />
    <Path d="M10 8l-4 4 4 4M6 12h9" />
  </Icon>
);

export const ActivityIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M3 12h4l2.5-6 5 12 2.5-6h4" />
  </Icon>
);

export const DownloadIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />
  </Icon>
);

export const FingerprintIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M6.5 6.2A8 8 0 0 1 20 12v1.5M4 12a8 8 0 0 1 1-3.9M12 8a4 4 0 0 1 4 4c0 3 .5 5 1.5 7M8 12a4 4 0 0 1 .8-2.4M12 12c0 3.5.8 6 2.3 8.5M8 15c.3 2.2 1.1 4.2 2.3 6M4.5 16c.3 1.4.8 2.8 1.5 4" />
  </Icon>
);

export const PaletteIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2z" />
    <Circle cx="7.5" cy="11.5" r="1" fill={p.color} />
    <Circle cx="10" cy="7.5" r="1" fill={p.color} />
    <Circle cx="14.5" cy="7.5" r="1" fill={p.color} />
  </Icon>
);

export const TimerIcon = (p: IconProps) => (
  <Icon {...p}>
    <Circle cx="12" cy="13" r="8" />
    <Path d="M12 9v4l2.5 2.5M9.5 2.5h5" />
  </Icon>
);

export const ExternalIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M14 4h6v6M20 4l-9 9M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
  </Icon>
);

export const RestoreIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" />
    <Path d="M4.5 4.5V9H9" />
  </Icon>
);

export const MoreIcon = (p: IconProps) => (
  <Icon {...p}>
    <Circle cx="12" cy="5.5" r="1.2" fill={p.color} />
    <Circle cx="12" cy="12" r="1.2" fill={p.color} />
    <Circle cx="12" cy="18.5" r="1.2" fill={p.color} />
  </Icon>
);

export const TagIcon = (p: IconProps) => (
  <Icon {...p}>
    <Path d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l8 8a1.4 1.4 0 0 1 0 2l-6.1 6.1a1.4 1.4 0 0 1-2 0z" />
    <Circle cx="8" cy="8" r="1.4" />
  </Icon>
);

export const WarningIcon = (p: IconProps) => (
  <Icon strokeWidth={2} {...p}>
    <Path d="M12 3.5 2.5 20h19z" />
    <Path d="M12 10v4.5M12 17.2v.2" />
  </Icon>
);

/** The brand mark (apps/web/src/components/ui/logo.tsx). */
export function LogoMark({ size = 32, soft = false }: { size?: number; soft?: boolean }) {
  const fill = soft ? '#eee9ff' : '#6d4aff';
  const stroke = soft ? '#6d4aff' : '#ffffff';
  const width = soft ? 2.4 : 2.6;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Rect width="32" height="32" rx="9" fill={fill} />
      <Circle cx="16" cy="13.5" r="5" fill="none" stroke={stroke} strokeWidth={width} />
      <Path d="M16 18.5v6" stroke={stroke} strokeWidth={width} strokeLinecap="round" />
    </Svg>
  );
}
