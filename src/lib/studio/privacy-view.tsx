import { requireNativeView } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

export type StudioResumeEvent = NativeSyntheticEvent<{ cycle: number; awayMs: number }>;

export const StudioPrivacyView = requireNativeView<ViewProps & {
  armed: boolean;
  acknowledgedCycle: number;
  onResume: (event: StudioResumeEvent) => void;
}>("StudioPrivacy");
