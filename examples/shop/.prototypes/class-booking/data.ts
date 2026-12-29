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
  { value: "today", label: "Today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "after", label: "Thursday" },
] as const;

export const classes: FitnessClass[] = [
  { id: "yoga", day: "today", time: "6:30 PM", minutes: 60, name: "Flow yoga", coach: "Hannah Reed", room: "Studio 2", icon: "yoga", level: "Beginner", left: 4, about: "Move with your breath and loosen your neck, shoulders and lower back. Good for people who sit all day; no experience needed." },
  { id: "cycle", day: "today", time: "7:00 PM", minutes: 45, name: "Indoor cycling", coach: "Marcus Lee", room: "Cycle room", icon: "bike", level: "Intermediate", left: 1, about: "Forty-five minutes of climbs and sprints set to music. Bring a towel and water." },
  { id: "strength", day: "today", time: "8:00 PM", minutes: 60, name: "Strength basics", coach: "Tom Okafor", room: "Weights area", icon: "dumbbell", level: "Beginner", left: 0, about: "Learn to squat, deadlift and press with good form. The coach corrects everyone in turn." },
  { id: "pilates", day: "tomorrow", time: "12:15 PM", minutes: 45, name: "Lunch Pilates", coach: "Hannah Reed", room: "Studio 1", icon: "human-handsup", level: "Beginner", left: 7, about: "Wake up your core and improve your posture over lunch." },
  { id: "boxing", day: "tomorrow", time: "7:30 PM", minutes: 60, name: "Intro to boxing", coach: "Diego Alvarez", room: "Boxing ring", icon: "boxing-glove", level: "Intermediate", left: 3, about: "Footwork, jabs and combinations, with two rounds on the pads. Gloves can be borrowed." },
  { id: "stretch", day: "after", time: "9:00 PM", minutes: 30, name: "Evening stretch", coach: "Tom Okafor", room: "Studio 2", icon: "meditation", level: "All levels", left: 12, about: "A slow full-body stretch to help you sleep." },
];

export const useBookings = createData<{ id: string; remind: boolean }[]>([]);

export const when = (item: FitnessClass) => `${days.find((day) => day.value === item.day)?.label}, ${item.time}`;

export function useClass() {
  const { params } = useNav();
  return classes.find((item) => item.id === params.id) ?? classes[0];
}
