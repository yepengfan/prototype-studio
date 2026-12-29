import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useNav } from "@prototype/runtime";
import { Appbar, Button, Card, Dialog, Icon, Portal, Snackbar, Text, useTheme } from "react-native-paper";
import { classes, useBookings, when } from "../data";
import { Screen } from "./screen";
import { TabBar } from "./tab-bar";

export function Bookings() {
  const { go, params } = useNav();
  const { colors } = useTheme();
  const [bookings, setBookings] = useBookings();
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [notice, setNotice] = useState(params.booked ? "预约成功" : "");
  const shown = params.state === "empty" ? [] : bookings;
  const cancel = () => {
    setBookings((all) => all.filter((booking) => booking.id !== cancelling));
    setCancelling(null);
    setNotice("已取消预约");
  };
  return (
    <Screen>
      <Appbar.Header>
        <Appbar.Content title="我的预约" />
      </Appbar.Header>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, padding: 16 }}>
        {shown.map((booking) => {
          const item = classes.find((entry) => entry.id === booking.id)!;
          return (
            <Card key={booking.id} mode="outlined">
              <Card.Title title={item.name} subtitle={`${when(item)}, ${item.room}`} left={(props) => <Icon {...props} source={item.icon} color={colors.primary} />} />
              <Card.Content>
                <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
                  {booking.remind ? "开课前 1 小时提醒" : "未开启提醒"}
                </Text>
              </Card.Content>
              <Card.Actions>
                <Button mode="text" onPress={() => setCancelling(booking.id)}>
                  取消预约
                </Button>
              </Card.Actions>
            </Card>
          );
        })}
        {shown.length === 0 && (
          <View style={{ alignItems: "center", gap: 8, paddingVertical: 64 }}>
            <Icon source="bookmark-outline" size={40} color={colors.onSurfaceVariant} />
            <Text variant="titleMedium">还没有预约</Text>
            <Button mode="contained-tonal" onPress={() => go("classes")}>
              去看看课程
            </Button>
          </View>
        )}
      </ScrollView>
      <View>
        <Snackbar visible={notice !== ""} onDismiss={() => setNotice("")} duration={4000}>
          {notice}
        </Snackbar>
      </View>
      <TabBar />
      <Portal>
        <Dialog visible={cancelling !== null} onDismiss={() => setCancelling(null)}>
          <Dialog.Title>取消这次预约?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">名额会立即释放给其他会员.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCancelling(null)}>保留</Button>
            <Button onPress={cancel}>取消预约</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}
