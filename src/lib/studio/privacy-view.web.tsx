import type { NativeSyntheticEvent } from "react-native";

export type StudioResumeEvent = NativeSyntheticEvent<{ cycle: number; awayMs: number }>;

export function StudioPrivacyView() {
  return null;
}

export function StudioBoundary({ children }: { children: React.ReactNode }) {
  return children;
}
