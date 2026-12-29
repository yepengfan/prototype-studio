import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useNav } from "@prototype/runtime";
import { Appbar, Button, Card, Divider, HelperText, List, Switch, TextInput, useTheme } from "react-native-paper";
import { useBookings, useClass, when } from "../data";
import { Screen } from "./screen";

export function Confirm() {
  const { go, back } = useNav();
  const item = useClass();
  const { colors } = useTheme();
  const [, setBookings] = useBookings();
  const [remind, setRemind] = useState(true);
  const [phone, setPhone] = useState("(212) 555-0142");
  const invalid = phone.replace(/\D/g, "").length !== 10;
  const book = () => {
    setBookings((all) => [...all.filter((booking) => booking.id !== item.id), { id: item.id, remind }]);
    go("bookings", { booked: item.id });
  };
  return (
    <Screen>
      <Appbar.Header>
        <Appbar.BackAction accessibilityLabel="Back" onPress={back} />
        <Appbar.Content title="Confirm booking" />
      </Appbar.Header>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 16, padding: 16 }}>
        <Card mode="contained">
          <Card.Title title={item.name} subtitle={`${when(item)}, ${item.room}`} titleVariant="titleLarge" />
        </Card>
        <View>
          <TextInput mode="outlined" label="Phone number" accessibilityLabel="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" error={invalid} />
          <HelperText type={invalid ? "error" : "info"}>{invalid ? "Enter a 10-digit phone number" : "We will only call if the class changes"}</HelperText>
        </View>
        <List.Item title="Class reminder" description="Notify me 1 hour before" style={{ marginLeft: -16, paddingRight: 0 }} right={() => <Switch accessibilityLabel="Class reminder" value={remind} onValueChange={setRemind} trackColor={{ true: colors.primaryContainer, false: colors.surfaceVariant }} />} />
      </ScrollView>
      <Divider />
      <View style={{ padding: 16 }}>
        <Button mode="contained" disabled={invalid} contentStyle={{ height: 48 }} onPress={book}>
          Confirm booking
        </Button>
      </View>
    </Screen>
  );
}
