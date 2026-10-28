import type { VaultApp } from '../../vault/useVaultApp';
import { FingerprintIcon, PuzzleIcon } from '../icons';
import { Banner, Screen, T, TopBar } from '../kit';
import { useNav } from '../nav';

export function BiometricsScreen(_props: { app: VaultApp }) {
  const nav = useNav();
  return (
    <Screen header={<TopBar title="Biometrics" onBack={() => nav.pop()} backTestID="page-back" />}>
      <FingerprintIcon color="#6d4aff" size={40} />
      <T v="heading">Unlock with biometrics</T>
      <Banner>Coming in the next build.</Banner>
    </Screen>
  );
}

export function AutofillScreen(_props: { app: VaultApp }) {
  const nav = useNav();
  return (
    <Screen header={<TopBar title="Autofill" onBack={() => nav.pop()} backTestID="page-back" />}>
      <PuzzleIcon color="#6d4aff" size={40} />
      <T v="heading">Autofill</T>
      <Banner>Coming in the next build.</Banner>
    </Screen>
  );
}
