import { requireNativeView } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

export type StudioResumeEvent = NativeSyntheticEvent<{ cycle: number; awayMs: number }>;

type LifecycleProps = {
  armed: boolean;
  acknowledgedCycle: number;
  onResume: (event: StudioResumeEvent) => void;
};

export const StudioPrivacyView = requireNativeView<ViewProps & (
  LifecycleProps | { armed: false; acknowledgedCycle?: never; onResume?: never }
)>("StudioPrivacy");
