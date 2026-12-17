import { Alert, Platform } from "react-native";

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
  if (Platform.OS === "web") {
    if (globalThis.confirm?.(`${options.title}\n\n${options.message}`)) options.onConfirm();
    return;
  }
  Alert.alert(options.title, options.message, [
    { text: options.cancel, style: "cancel" },
    {
      text: options.confirm,
      style: options.destructive ? "destructive" : "default",
      onPress: options.onConfirm,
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
