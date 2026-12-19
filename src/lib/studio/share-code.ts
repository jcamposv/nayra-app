import { Share } from "react-native";

export function shareCode(message: string) {
  return Share.share({ message });
}
