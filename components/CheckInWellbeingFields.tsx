import type { Dispatch, SetStateAction } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { hasSymptom, moodOptions, symptomOptions, toggleSymptom } from "@/utils/checkIn";
import type { JournalEntry } from "@/utils/cycle";
import { FlowerMood, FormSectionHeading } from "./EntryControls";
import { ThemedInput } from "./ThemedInput";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function CheckInWellbeingFields({ entry, setEntry, disabled, editing, past, initialField,
  moreSymptoms, setMoreSymptoms, customMood, setCustomMood }: {
  entry: JournalEntry; setEntry: (update: (previous: JournalEntry) => JournalEntry) => void;
  disabled: boolean; editing: boolean; past: boolean; initialField?: keyof JournalEntry;
  moreSymptoms: boolean; setMoreSymptoms: Dispatch<SetStateAction<boolean>>;
  customMood: boolean; setCustomMood: Dispatch<SetStateAction<boolean>>;
}) {
  const { theme, styles: g } = useAppTheme();
  return <>
    <View style={g.formSection}>
      <FormSectionHeading title="Symptoms" />
      <View style={g.tagRow}>
        {symptomOptions.map((symptom) => (
          <Pressable
            key={symptom}
            accessibilityRole="button"
            accessibilityState={{
              selected: hasSymptom(entry.symptoms, symptom),
            }}
            disabled={disabled}
            onPress={() =>
              setEntry((previous) => ({
                ...previous,
                symptoms: toggleSymptom(previous.symptoms, symptom),
              }))
            }
            style={[
              g.symptomChip,
              hasSymptom(entry.symptoms, symptom) && g.symptomChipSelected,
            ]}
          >
            <Text style={g.tagText}>{symptom}</Text>
          </Pressable>
        ))}
        {entry.symptoms
          .split(",")
          .map((value) => value.trim())
          .filter(
            (value) =>
              value &&
              !symptomOptions.some(
                (symptom) => symptom.toLowerCase() === value.toLowerCase(),
              ),
          )
          .map((value, index) => (
            <Pressable
              key={`custom-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${value} symptom`}
              accessibilityState={{ selected: true }}
              disabled={disabled}
              onPress={() =>
                setEntry((previous) => ({
                  ...previous,
                  symptoms: toggleSymptom(previous.symptoms, value),
                }))
              }
              style={[g.symptomChip, g.symptomChipSelected]}
            >
              <Text style={g.tagText}>{value} ×</Text>
            </Pressable>
          ))}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: moreSymptoms }}
          disabled={disabled}
          onPress={() => setMoreSymptoms((value) => !value)}
          style={[g.borderlessChoice, g.choiceHighlight]}
        >
          <Text style={g.tagText}>+ Other</Text>
        </Pressable>
      </View>
      {(moreSymptoms ||
        (!!initialField && initialField === "symptoms")) && (
        <ThemedInput
          accessibilityLabel="Symptoms"
          value={entry.symptoms}
          editable={!disabled}
          onChangeText={(value) =>
            setEntry((previous) => ({ ...previous, symptoms: value }))
          }
          maxLength={5000}
          multiline
          placeholder="Add symptoms, separated by commas"
          placeholderTextColor={theme.colors.placeholder}
        />
      )}
    </View>
    <View style={g.formSection}>
      <FormSectionHeading title="Mood" />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "space-between",
          gap: 4,
        }}
      >
        {moodOptions.map((mood) => (
          <Pressable
            key={mood}
            accessibilityRole="button"
            accessibilityLabel={`${mood} mood`}
            accessibilityState={{ selected: hasSymptom(entry.mood, mood) }}
            disabled={disabled}
            onPress={() =>
              setEntry((previous) => ({
                ...previous,
                mood: toggleSymptom(previous.mood, mood),
              }))
            }
            style={g.moodChoice}
          >
            <FlowerMood mood={mood} selected={hasSymptom(entry.mood, mood)} />
            <View
              style={[
                g.moodLabel,
                hasSymptom(entry.mood, mood) && {
                  backgroundColor: theme.colors.roseWash,
                },
              ]}
            >
              <Text style={g.tagText}>{mood}</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        onPress={() => setCustomMood((value) => !value)}
      >
        <Text style={g.caption}>
          Use your own words {customMood ? "▴" : "▾"}
        </Text>
      </Pressable>
      {(customMood ||
        (!!entry.mood &&
          entry.mood.split(",").some(value => !moodOptions.some(mood => mood === value.trim())))) && (
        <ThemedInput
          accessibilityLabel="Mood"
          editable={!disabled}
          value={entry.mood}
          maxLength={200}
          onChangeText={(value) =>
            setEntry((previous) => ({ ...previous, mood: value }))
          }
        />
      )}
    </View>
    <View style={g.formSection}>
      <FormSectionHeading
        title={past ? "Notes" : "A little space for your thoughts"}
      />
      <View style={{ paddingHorizontal: theme.spacing.xs, paddingBottom: theme.spacing.xs }}>
        <ThemedInput
          accessibilityLabel="Notes"
          autoFocus={editing && initialField === "notes"}
          editable={!disabled}
          value={entry.notes}
          onChangeText={(value) =>
            setEntry((previous) => ({ ...previous, notes: value }))
          }
          multiline
          maxLength={5000}
          placeholder="Anything you’d like to remember…"
          placeholderTextColor={theme.colors.placeholder}
          style={g.noteInput}
        />
      </View>
    </View>

  </>;
}
