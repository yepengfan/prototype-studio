import { ScrollView, View } from "react-native";
import { useNav } from "@prototype/runtime";
import { Appbar, Avatar, Button, Chip, Divider, List, Text, useTheme } from "react-native-paper";
import { useClass, when } from "../data";
import { Screen } from "./screen";

export function ClassDetail() {
  const { go, back, params } = useNav();
  const { colors } = useTheme();
  const item = useClass();
  const full = params.state === "full" || item.left === 0;
  return (
    <Screen>
      <Appbar.Header>
        <Appbar.BackAction accessibilityLabel="Back" onPress={back} />
        <Appbar.Content title="Class details" />
      </Appbar.Header>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, padding: 16 }}>
          <Avatar.Icon icon={item.icon} size={64} />
          <View style={{ flex: 1, alignItems: "flex-start", gap: 8 }}>
            <Text variant="headlineSmall">{item.name}</Text>
            <Chip compact>{item.level}</Chip>
          </View>
        </View>
        <Text variant="bodyLarge" style={{ paddingHorizontal: 16, paddingBottom: 16, color: colors.onSurfaceVariant }}>
          {item.about}
        </Text>
        <Divider />
        <List.Item title={when(item)} description={`${item.minutes} minutes`} left={(props) => <List.Icon {...props} icon="clock-outline" />} />
        <List.Item title={item.coach} description="Coach" left={(props) => <List.Icon {...props} icon="account-outline" />} />
        <List.Item title={item.room} description="Location" left={(props) => <List.Icon {...props} icon="map-marker-outline" />} />
      </ScrollView>
      <Divider />
      <View style={{ gap: 8, padding: 16 }}>
        <Text variant="bodyMedium" style={{ textAlign: "center", color: colors.onSurfaceVariant }}>
          {full ? "This class is full. Try another one." : item.left === 1 ? "1 spot left" : `${item.left} spots left`}
        </Text>
        <Button mode="contained" disabled={full} contentStyle={{ height: 48 }} onPress={() => go("confirm", { id: item.id })}>
          {full ? "Class full" : "Book"}
        </Button>
      </View>
    </Screen>
  );
}
