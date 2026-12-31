import { dateKey, parseDate } from "@/utils/cycle";
import { jumpDateBounds } from "@/utils/dateWheel";
import { DatePickerDialog } from "./DatePickerDialog";
import { useToday } from "./useToday";

export function JumpToDateModal({ visible, initial, onClose, onJump, minDate, maxDate }: {
  visible: boolean; initial: Date; minDate?: string; maxDate?: string; onClose: () => void; onJump: (date: Date) => void;
}) {
  const today = useToday();
  const bounds = jumpDateBounds(today, [], minDate);
  if (!visible) return null;
  const month = dateKey(initial);
  return <DatePickerDialog centerSelectedDate title="Jump to date" value={today.slice(0, 7) === month.slice(0, 7) ? today : month} minDate={minDate ?? bounds.minDate} maxDate={maxDate ?? bounds.maxDate}
    onCancel={onClose} onConfirm={date => { onJump(parseDate(date)); onClose(); }} />;
}
