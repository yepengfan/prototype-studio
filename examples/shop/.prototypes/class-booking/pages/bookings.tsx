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
  const [notice, setNotice] = useState(params.booked ? "Class booked" : "");
  const shown = params.state === "empty" ? [] : bookings;
  const cancel = () => {
    setBookings((all) => all.filter((booking) => booking.id !== cancelling));
    setCancelling(null);
    setNotice("Booking cancelled");
  };
  return (
    <Screen>
      <Appbar.Header>
        <Appbar.Content title="My bookings" />
      </Appbar.Header>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, padding: 16 }}>
        {shown.map((booking) => {
          const item = classes.find((entry) => entry.id === booking.id)!;
          return (
            <Card key={booking.id} mode="outlined">
              <Card.Title title={item.name} subtitle={`${when(item)}, ${item.room}`} left={(props) => <Icon {...props} source={item.icon} color={colors.primary} />} />
              <Card.Content>
                <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
                  {booking.remind ? "Reminder 1 hour before class" : "Reminder off"}
                </Text>
              </Card.Content>
              <Card.Actions>
                <Button mode="text" onPress={() => setCancelling(booking.id)}>
                  Cancel booking
                </Button>
              </Card.Actions>
            </Card>
          );
        })}
        {shown.length === 0 && (
          <View style={{ alignItems: "center", gap: 8, paddingVertical: 64 }}>
            <Icon source="bookmark-outline" size={40} color={colors.onSurfaceVariant} />
            <Text variant="titleMedium">No bookings yet</Text>
            <Button mode="contained-tonal" onPress={() => go("classes")}>
              Browse classes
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
          <Dialog.Title>Cancel this booking?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Your spot goes to another member right away.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCancelling(null)}>Keep it</Button>
            <Button onPress={cancel}>Cancel booking</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}
