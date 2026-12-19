import { Share } from "react-native";

export function shareStudioContent(message: string, title?: string) {
  return Share.share({ message, title });
}
