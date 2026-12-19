import { requireNativeView } from "expo";
import { Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";

export type StudioResumeEvent = NativeSyntheticEvent<{ cycle: number; awayMs: number }>;

type LifecycleProps = {
  armed: boolean;
  contentVisible?: boolean;
  acknowledgedCycle: number;
  onResume: (event: StudioResumeEvent) => void;
};

export const StudioPrivacyView = requireNativeView<ViewProps & (
  LifecycleProps | { armed: false; acknowledgedCycle?: never; onResume?: never }
)>("StudioPrivacy");

// Sólo en iOS el navegador es hijo de la vista nativa. Android conserva
// el marcador fuera del árbol oculto y registra cada ventana por separado.
export function StudioBoundary({
  visible, children, style, ...props
}: LifecycleProps & Pick<ViewProps, "children" | "style"> & { visible: boolean }) {
  if (Platform.OS === "ios") {
    return (
      <StudioPrivacyView {...props} contentVisible={visible} style={{ flex: 1 }}>
        {children}
      </StudioPrivacyView>
    );
  }
  return (
    <>
      {children}
      <StudioPrivacyView {...props} pointerEvents="none" style={style} />
    </>
  );
}
