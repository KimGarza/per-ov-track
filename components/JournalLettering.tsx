import { Fragment } from "react";
import { Text } from "react-native";
import type { DiaryFormatting, DiaryTextRun } from "@/utils/cycle";
import { diaryFont, diaryHighlight, diaryInk } from "./JournalTools";

export function letteringStyle(formatting: DiaryFormatting) {
  return {
    fontFamily: diaryFont(formatting.font),
    color: diaryInk[formatting.ink],
    backgroundColor: diaryHighlight[formatting.highlight],
  };
}

export function JournalLettering({ value, formatting, runs = [] }: {
  value: string;
  formatting: DiaryFormatting;
  runs?: DiaryTextRun[];
}) {
  let position = 0;
  const baseStyle = letteringStyle(formatting);
  return <>{runs.map(({ start, end, ...style }) => {
    const gap = value.slice(position, start);
    position = end;
    return <Fragment key={start}>
      {!!gap && <Text style={baseStyle}>{gap}</Text>}
      <Text style={letteringStyle({ ...formatting, ...style })}>{value.slice(start, end)}</Text>
    </Fragment>;
  })}{position < value.length && <Text style={baseStyle}>{value.slice(position)}</Text>}</>;
}
