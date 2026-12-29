import { useNav } from "@prototype/runtime";
import { BottomNavigation } from "react-native-paper";

const routes = [
  { key: "classes", title: "Classes", focusedIcon: "calendar-blank", unfocusedIcon: "calendar-blank-outline" },
  { key: "bookings", title: "My bookings", focusedIcon: "bookmark", unfocusedIcon: "bookmark-outline" },
];

export function TabBar() {
  const { page, go } = useNav();
  return <BottomNavigation.Bar navigationState={{ index: routes.findIndex((route) => route.key === page), routes }} onTabPress={({ route }) => route.key !== page && go(route.key)} />;
}
