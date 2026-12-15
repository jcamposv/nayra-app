import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/button";
import { Field, NO_AUTOFILL } from "@/components/studio/ui";
import { mfaErrorKey, normalizeRecoveryCode } from "@/lib/studio/mfa";
import { useStudio } from "@/lib/studio/studio-context";

/**
 * Entrar sin el teléfono: el código de recuperación que se guardó al activar
 * la verificación en la web. Canjearlo la desactiva.
 */
export function RecoveryForm({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const { t } = useTranslation();
  const { recoverWithCode } = useStudio();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // El botón se deshabilita al enviar; la tecla «ir» del teclado, no.
  const busy = useRef(false);

  const onSubmit = useCallback(async () => {
    if (busy.current) return;
    const normalized = normalizeRecoveryCode(code);
    if (!normalized) {
      setError(t("studio.mfa.errors.recoveryFormat"));
      return;
    }
    busy.current = true;
    setPending(true);
    onBusyChange(true);
    setError(null);
    try {
      await recoverWithCode(normalized);
    } catch (cause) {
      setError(t(mfaErrorKey(cause)));
    } finally {
      busy.current = false;
      setPending(false);
      onBusyChange(false);
    }
  }, [code, recoverWithCode, onBusyChange, t]);

  return (
    <>
      <Field
        label={t("studio.mfa.recoveryLabel")}
        value={code}
        onChangeText={(value) => {
          setCode(value);
          setError(null);
        }}
        error={error}
        autoFocus
        placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
        autoCapitalize="characters"
        autoCorrect={false}
        spellCheck={false}
        {...NO_AUTOFILL}
        returnKeyType="go"
        onSubmitEditing={() => void onSubmit()}
      />
      <Button
        label={t("studio.mfa.recoverySubmit")}
        onPress={() => void onSubmit()}
        disabled={code.trim().length === 0}
        loading={pending}
      />
    </>
  );
}
