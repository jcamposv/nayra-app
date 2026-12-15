import { useCallback, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/button";
import { Field } from "@/components/studio/ui";
import { mfaFailureKey, TOTP_LENGTH, totpDigits, totpFailure } from "@/lib/studio/mfa";
import { useStudio } from "@/lib/studio/studio-context";

/**
 * El código de 6 dígitos de la app de autenticación. El teclado lo ofrece
 * solo (código de un solo uso) y se puede pegar con espacios; al llegar a los
 * 6 dígitos se envía sin tocar el botón.
 */
export function TotpForm() {
  const { t } = useTranslation();
  const { verifyMfa } = useStudio();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const submit = useCallback(
    async (value: string) => {
      if (busy.current || value.length !== TOTP_LENGTH) return;
      busy.current = true;
      setPending(true);
      setError(null);
      try {
        await verifyMfa(value);
      } catch (cause) {
        // Solo el motivo: el código no se registra.
        setError(t(mfaFailureKey(totpFailure(cause))));
        // El código ya no sirve: el siguiente se escribe o se pega entero.
        setCode("");
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [verifyMfa, t],
  );

  const onChange = (value: string) => {
    const next = totpDigits(value);
    setCode(next);
    setError(null);
    if (next.length === TOTP_LENGTH && next !== code) void submit(next);
  };

  return (
    <>
      <Field
        label={t("studio.mfa.codeLabel")}
        value={code}
        onChangeText={onChange}
        error={error}
        autoFocus
        keyboardType="number-pad"
        inputMode="numeric"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={() => void submit(code)}
        style={styles.code}
      />
      <Button
        label={t("studio.mfa.submit")}
        onPress={() => void submit(code)}
        disabled={code.length !== TOTP_LENGTH}
        loading={pending}
      />
    </>
  );
}

const styles = StyleSheet.create({
  code: { fontSize: 22, letterSpacing: 6, fontVariant: ["tabular-nums"] },
});
