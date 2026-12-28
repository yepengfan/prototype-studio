import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useNav } from "@prototype/runtime";
import { Appbar, Chip, Icon, List, SegmentedButtons, Text, useTheme } from "react-native-paper";
import { classes, days } from "../data";
import { Screen } from "./screen";
import { TabBar } from "./tab-bar";

export function Classes() {
  const { go, params } = useNav();
  const { colors } = useTheme();
  const [day, setDay] = useState<string>("today");
  const shown = params.state === "empty" ? [] : classes.filter((item) => item.day === day);
  return (
    <Screen>
      <Appbar.Header>
        <Appbar.Content title="课程" />
      </Appbar.Header>
      <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
        <SegmentedButtons value={day} onValueChange={setDay} buttons={days.map((item) => ({ ...item }))} />
      </View>
      <ScrollView style={{ flex: 1 }}>
        {shown.map((item) => (
          <List.Item
            key={item.id}
            title={item.name}
            description={`${item.time}, ${item.minutes} 分钟\n${item.coach}, ${item.room}`}
            descriptionNumberOfLines={2}
            onPress={() => go("class", { id: item.id })}
            left={(props) => <List.Icon {...props} icon={item.icon} color={colors.primary} />}
            right={() => (
              <View style={{ justifyContent: "center" }}>
                <Chip compact mode={item.left ? "flat" : "outlined"}>
                  {item.left ? `剩 ${item.left} 位` : "已约满"}
                </Chip>
              </View>
            )}
          />
        ))}
        {shown.length === 0 && (
          <View style={{ alignItems: "center", gap: 8, padding: 64 }}>
            <Icon source="calendar-remove-outline" size={40} color={colors.onSurfaceVariant} />
            <Text variant="titleMedium">这天没有课程</Text>
            <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
              看看其他日期吧
            </Text>
          </View>
        )}
      </ScrollView>
      <TabBar />
    </Screen>
  );
}
