import { router, useLocalSearchParams } from "expo-router";
import { JournalBook } from "@/components/JournalBook";
export default function JournalScreen() {
  const { day, review } = useLocalSearchParams<{ day?: string; review?: string }>();
  return <JournalBook initialDay={day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined}
    openForReview={review === "1"} onClose={() => {
      if (router.canGoBack()) router.back();
      else router.replace("/(tabs)/calendar");
    }} />;
}
