import { Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { CalendarDays, Images, Settings } from "lucide-react-native";

import { useStudio } from "@/lib/studio/studio-context";
import { colors, fonts } from "@/lib/theme";

/** Pestañas del estudio. La Agenda solo aparece si el plan la incluye. */
export default function StudioTabsLayout() {
  const { t } = useTranslation();
  const { me } = useStudio();
  const agenda = me?.modules.agenda ?? false;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.foreground,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.canvas,
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: 12 },
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("studio.tabs.galleries"),
          tabBarIcon: ({ color }) => <Images size={24} color={color} strokeWidth={1.25} />,
        }}
      />
      <Tabs.Screen
        name="agenda"
        options={{
          title: t("studio.tabs.agenda"),
          href: agenda ? undefined : null,
          tabBarIcon: ({ color }) => <CalendarDays size={24} color={color} strokeWidth={1.25} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t("studio.tabs.settings"),
          tabBarIcon: ({ color }) => <Settings size={24} color={color} strokeWidth={1.25} />,
        }}
      />
    </Tabs>
  );
}
