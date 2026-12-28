import { createData, useNav } from "@prototype/runtime";

export type FitnessClass = {
  id: string;
  day: "today" | "tomorrow" | "after";
  time: string;
  minutes: number;
  name: string;
  coach: string;
  room: string;
  icon: string;
  level: string;
  left: number;
  about: string;
};

export const days = [
  { value: "today", label: "今天" },
  { value: "tomorrow", label: "明天" },
  { value: "after", label: "后天" },
] as const;

export const classes: FitnessClass[] = [
  { id: "yoga", day: "today", time: "18:30", minutes: 60, name: "流瑜伽", coach: "沈知夏", room: "2 号教室", icon: "yoga", level: "初级", left: 4, about: "跟随呼吸连贯地完成体式, 放松肩颈和下背. 适合久坐的上班族, 不需要基础." },
  { id: "cycle", day: "today", time: "19:00", minutes: 45, name: "动感单车", coach: "Marcus Lee", room: "单车房", icon: "bike", level: "中级", left: 1, about: "音乐节奏配合坡度变化, 四十五分钟高效燃脂. 请自带毛巾和水." },
  { id: "strength", day: "today", time: "20:00", minutes: 60, name: "基础力量", coach: "顾川", room: "力量区", icon: "dumbbell", level: "初级", left: 0, about: "学习深蹲, 硬拉和推举的标准动作, 教练逐个纠正." },
  { id: "pilates", day: "tomorrow", time: "12:15", minutes: 45, name: "午间普拉提", coach: "沈知夏", room: "1 号教室", icon: "human-handsup", level: "初级", left: 7, about: "利用午休激活核心, 改善体态." },
  { id: "boxing", day: "tomorrow", time: "19:30", minutes: 60, name: "拳击入门", coach: "Diego Alvarez", room: "擂台区", icon: "boxing-glove", level: "中级", left: 3, about: "步伐, 直拳和组合拳, 含两轮打靶. 可借用拳套." },
  { id: "stretch", day: "after", time: "21:00", minutes: 30, name: "睡前拉伸", coach: "顾川", room: "2 号教室", icon: "meditation", level: "不限", left: 12, about: "全身静态拉伸, 帮助入睡." },
];

export const useBookings = createData<{ id: string; remind: boolean }[]>([]);

export const when = (item: FitnessClass) => `${days.find((day) => day.value === item.day)?.label} ${item.time}`;

export function useClass() {
  const { params } = useNav();
  return classes.find((item) => item.id === params.id) ?? classes[0];
}
