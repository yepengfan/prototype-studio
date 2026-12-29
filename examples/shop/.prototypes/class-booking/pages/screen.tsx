import type { ReactNode } from "react";
import { View } from "react-native";
import { useTheme } from "react-native-paper";

/** Fills the phone with the theme's background, so app bars and content match. */
export function Screen({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View style={{ flex: 1, backgroundColor: colors.background }}>{children}</View>;
}
