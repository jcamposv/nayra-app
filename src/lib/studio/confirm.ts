import { Alert, AppState, Platform } from "react-native";

// Una alerta del sistema puede sobrevivir a la pantalla que la abrió.
// Cada permiso sólo dura hasta el siguiente bloqueo o cambio de sesión.
let permission: (() => boolean) | null = null;
let interruption = 0;

export function invalidateConfirmations() {
  interruption += 1;
}

export function allowConfirmations(sessionCurrent: () => boolean) {
  permission = sessionCurrent;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state !== "active") invalidateConfirmations();
  });
  return () => {
    subscription.remove();
    if (permission === sessionCurrent) permission = null;
    invalidateConfirmations();
  };
}

/**
 * Confirmación antes de una acción. En la web de Expo `Alert.alert` no hace
 * nada (react-native-web no lo implementa), así que ahí se usa el diálogo del
 * navegador.
 */
export function confirmAction(options: {
  title: string;
  message: string;
  confirm: string;
  cancel: string;
  destructive?: boolean;
  onConfirm: () => void;
}): void {
  const granted = permission;
  if (!granted || !granted()) return;
  const opened = interruption;
  let consumed = false;
  const accept = () => {
    if (consumed) return;
    consumed = true;
    if (opened !== interruption || granted !== permission || !granted()) return;
    if (AppState.currentState && AppState.currentState !== "active") return;
    options.onConfirm();
  };
  if (Platform.OS === "web") {
    if (globalThis.confirm?.(`${options.title}\n\n${options.message}`)) accept();
    return;
  }
  Alert.alert(options.title, options.message, [
    { text: options.cancel, style: "cancel" },
    {
      text: options.confirm,
      style: options.destructive ? "destructive" : "default",
      onPress: accept,
    },
  ]);
}

/** Aviso informativo que se cierra con «OK» y luego sigue. */
export function informThen(title: string, message: string, then: () => void): void {
  if (Platform.OS === "web") {
    globalThis.alert?.(`${title}\n\n${message}`);
    then();
    return;
  }
  Alert.alert(title, message, [{ text: "OK", onPress: then }]);
}

/** Aviso informativo que se cierra con «OK». */
export function inform(title: string, message: string): void {
  informThen(title, message, () => {});
}
