import { dateKey, parseDate } from "@/utils/cycle";
import { DatePickerDialog } from "./DatePickerDialog";
import { useToday } from "./useToday";

export function JumpToDateModal({ visible, initial, onClose, onJump, minDate }: {
  visible: boolean; initial: Date; minDate?: string; onClose: () => void; onJump: (date: Date) => void;
}) {
  const today = useToday();
  if (!visible) return null;
  const month = dateKey(initial);
  return <DatePickerDialog title="Jump to date" value={today.slice(0, 7) === month.slice(0, 7) ? today : month} minDate={minDate}
    onCancel={onClose} onConfirm={date => { onJump(parseDate(date)); onClose(); }} />;
}
