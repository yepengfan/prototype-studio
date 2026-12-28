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
  const [phone, setPhone] = useState("138 0013 8000");
  const invalid = phone.replace(/\D/g, "").length !== 11;
  const book = () => {
    setBookings((all) => [...all.filter((booking) => booking.id !== item.id), { id: item.id, remind }]);
    go("bookings", { booked: item.id });
  };
  return (
    <Screen>
      <Appbar.Header>
        <Appbar.BackAction accessibilityLabel="返回" onPress={back} />
        <Appbar.Content title="确认预约" />
      </Appbar.Header>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 16, padding: 16 }}>
        <Card mode="contained">
          <Card.Title title={item.name} subtitle={`${when(item)}, ${item.room}`} titleVariant="titleLarge" />
        </Card>
        <View>
          <TextInput mode="outlined" label="联系电话" accessibilityLabel="联系电话" value={phone} onChangeText={setPhone} keyboardType="phone-pad" error={invalid} />
          <HelperText type={invalid ? "error" : "info"}>{invalid ? "请输入 11 位手机号" : "课程有变动时会联系你"}</HelperText>
        </View>
        <List.Item title="开课提醒" description="提前 1 小时通知我" style={{ marginLeft: -16, paddingRight: 0 }} right={() => <Switch accessibilityLabel="开课提醒" value={remind} onValueChange={setRemind} trackColor={{ true: colors.primaryContainer, false: colors.surfaceVariant }} />} />
      </ScrollView>
      <Divider />
      <View style={{ padding: 16 }}>
        <Button mode="contained" disabled={invalid} contentStyle={{ height: 48 }} onPress={book}>
          确认预约
        </Button>
      </View>
    </Screen>
  );
}
