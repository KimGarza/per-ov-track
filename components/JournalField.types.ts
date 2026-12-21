import type { StyleProp, TextStyle } from "react-native";
import type { DiaryFormatting, DiaryTextRun } from "@/utils/cycle";

export type JournalFieldProps = {
  label: string;
  value: string;
  formatting: DiaryFormatting;
  runs?: DiaryTextRun[];
  editable: boolean;
  autoFocus?: boolean;
  resumeEditing?: number;
  multiline?: boolean;
  maxLength: number;
  placeholder: string;
  style: StyleProp<TextStyle>;
  onUndoRedo?: (redo: boolean) => void;
  onChange: (value: string) => void;
  onSelection: (start: number, end: number) => void;
};
