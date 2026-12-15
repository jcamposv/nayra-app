import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AuthLink, AuthScreen } from "@/components/studio/auth-screen";
import { RecoveryForm } from "@/components/studio/mfa/recovery-form";
import { TotpForm } from "@/components/studio/mfa/totp-form";
import { useStudio } from "@/lib/studio/studio-context";

type VariantProps = { onSwitch: () => void };

/** El código de la app de autenticación. */
function TotpChallenge({ onSwitch }: VariantProps) {
  const { t } = useTranslation();
  const { cancelMfa } = useStudio();
  const [busy, setBusy] = useState(false);
  return (
    <AuthScreen
      title={t("studio.mfa.title")}
      hint={t("studio.mfa.hint")}
      onBack={() => void cancelMfa()}
      backDisabled={busy}
    >
      <TotpForm onBusyChange={setBusy} />
      <AuthLink label={t("studio.mfa.useRecovery")} onPress={onSwitch} disabled={busy} />
    </AuthScreen>
  );
}

/** Sin el teléfono: el código de recuperación. */
function RecoveryChallenge({ onSwitch }: VariantProps) {
  const { t } = useTranslation();
  const { cancelMfa } = useStudio();
  const [busy, setBusy] = useState(false);
  return (
    <AuthScreen
      title={t("studio.mfa.recoveryTitle")}
      hint={t("studio.mfa.recoveryHint")}
      onBack={() => void cancelMfa()}
      backDisabled={busy}
    >
      <RecoveryForm onBusyChange={setBusy} />
      <AuthLink label={t("studio.mfa.useApp")} onPress={onSwitch} disabled={busy} />
    </AuthScreen>
  );
}

/**
 * Segundo paso del inicio de sesión (nayra #69). Volver cierra la sesión a
 * medias y regresa al inicio de sesión; con un envío en curso, ni volver ni
 * cambiar de vía, para que su respuesta no llegue a una pantalla que ya no
 * está (cada formulario suelta el control a los 15 s).
 */
export function MfaChallenge() {
  const [recovery, setRecovery] = useState(false);
  return recovery ? (
    <RecoveryChallenge onSwitch={() => setRecovery(false)} />
  ) : (
    <TotpChallenge onSwitch={() => setRecovery(true)} />
  );
}
