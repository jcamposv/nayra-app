import { requireNativeModule } from "expo";

const privacy = requireNativeModule<{ shareCode(message: string): Promise<void> }>("StudioPrivacy");

export function shareCode(message: string) {
  return privacy.shareCode(message);
}
