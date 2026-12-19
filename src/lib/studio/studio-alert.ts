import { Alert } from "react-native";

export function studioAlert(
  title: string, message: string, accept: string, onAccept: () => void,
  cancel?: string, destructive = false,
) {
  Alert.alert(title, message, [
    ...(cancel ? [{ text: cancel, style: "cancel" as const }] : []),
    { text: accept, style: destructive ? "destructive" : "default", onPress: onAccept },
  ]);
}
