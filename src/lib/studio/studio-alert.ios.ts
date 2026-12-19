import { requireNativeModule } from "expo";

const privacy = requireNativeModule<{
  dismissConfirmation(): Promise<void>;
  alert(title: string, message: string, accept: string, cancel: string | null, destructive: boolean): Promise<boolean>;
}>("StudioPrivacy");

export function dismissStudioConfirmation() {
  void privacy.dismissConfirmation();
}

export function studioAlert(
  title: string, message: string, accept: string, onAccept: () => void,
  cancel?: string, destructive = false,
) {
  void privacy.alert(title, message, accept, cancel ?? null, destructive).then((accepted) => {
    if (accepted) onAccept();
  });
}
