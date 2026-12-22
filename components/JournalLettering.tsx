import { Fragment } from "react";
import { Text } from "react-native";
import type { DiaryFormatting, DiaryTextRun } from "@/utils/cycle";
import { diaryFont, diaryHighlight, diaryInk } from "./JournalTools";

export function letteringStyle(formatting: DiaryFormatting) {
  return {
    fontFamily: diaryFont(formatting.font),
    color: diaryInk[formatting.ink],
    backgroundColor: diaryHighlight[formatting.highlight],
    ...(formatting.bold !== undefined && { fontWeight: formatting.bold ? "bold" as const : "normal" as const }),
    ...(formatting.italic !== undefined && { fontStyle: formatting.italic ? "italic" as const : "normal" as const }),
    ...(formatting.underline !== undefined && { textDecorationLine: formatting.underline ? "underline" as const : "none" as const }),
    ...(formatting.size !== undefined && { fontSize: formatting.size }),
  };
}

export function JournalLettering({ value, formatting, runs = [] }: {
  value: string;
  formatting: DiaryFormatting;
  runs?: DiaryTextRun[];
}) {
  const baseStyle = letteringStyle(formatting);
  const tail = value.slice(runs.at(-1)?.end ?? 0);
  return <>{runs.map(({ start, end, ...style }, index) => {
    const gap = value.slice(runs[index - 1]?.end ?? 0, start);
    return <Fragment key={start}>
      {!!gap && <Text style={baseStyle}>{gap}</Text>}
      <Text style={letteringStyle({ ...formatting, ...style })}>{value.slice(start, end)}</Text>
    </Fragment>;
  })}{!!tail && <Text style={baseStyle}>{tail}</Text>}</>;
}
