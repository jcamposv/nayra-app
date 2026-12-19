import { requireNativeModule } from "expo";

const privacy = requireNativeModule<{ share(message: string, title?: string): Promise<void> }>("StudioPrivacy");

export function shareStudioContent(message: string, title?: string) {
  return privacy.share(message, title);
}
