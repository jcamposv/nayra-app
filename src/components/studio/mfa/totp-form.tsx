import { useCallback, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/button";
import { Field } from "@/components/studio/ui";
import { MfaError, mfaErrorKey, TOTP_LENGTH, totpDigits } from "@/lib/studio/mfa";
import { useStudio } from "@/lib/studio/studio-context";

/** Fallos seguidos a partir de los cuales se sugiere mirar la hora del teléfono. */
const CLOCK_HINT_AFTER = 2;

/**
 * El código de 6 dígitos de la app de autenticación. El teclado lo ofrece
 * solo (código de un solo uso) y se puede pegar con espacios; al llegar a los
 * 6 dígitos se envía sin tocar el botón.
 */
export function TotpForm({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const { t } = useTranslation();
  const { verifyMfa } = useStudio();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const misses = useRef(0);

  const submit = useCallback(
    async (value: string) => {
      if (busy.current || value.length !== TOTP_LENGTH) return;
      busy.current = true;
      setPending(true);
      onBusyChange(true);
      setError(null);
      try {
        await verifyMfa(value);
      } catch (cause) {
        // Con la hora del teléfono desfasada ningún código sirve: tras
        // varios fallos se dice, en vez de pedir otro código sin más.
        const wrong = cause instanceof MfaError && cause.failure === "invalid";
        misses.current = wrong ? misses.current + 1 : misses.current;
        const text = t(mfaErrorKey(cause));
        setError(
          wrong && misses.current >= CLOCK_HINT_AFTER
            ? `${text} ${t("studio.mfa.errors.clock")}`
            : text,
        );
        // El código ya no sirve: el siguiente se escribe o se pega entero.
        setCode("");
      } finally {
        busy.current = false;
        setPending(false);
        onBusyChange(false);
      }
    },
    [verifyMfa, onBusyChange, t],
  );

  const onChange = (value: string) => {
    const next = totpDigits(value);
    setCode(next);
    // El error sigue a la vista (y para el lector de pantalla) mientras se
    // escribe el código siguiente: el campo se vació solo.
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
        // iOS: el botón sobre el teclado numérico, en el idioma de la app.
        inputAccessoryViewButtonLabel={t("studio.common.done")}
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
