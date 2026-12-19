const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

function sources(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const file = join(root, entry.name);
    return entry.isDirectory() ? sources(file) : /\.tsx?$/.test(file) ? [file] : [];
  });
}

test("all bordered text input consumers use the shared themed field; journal writing stays borderless", () => {
  for (const file of [...sources("components"), ...sources("src/app")]) {
    if (["components/ThemedInput.tsx", "components/JournalField.tsx"].includes(file)) continue;
    assert.doesNotMatch(readFileSync(file, "utf8"), /<TextInput\b|<input\b|<textarea\b/, file);
  }
  const theme = readFileSync("constants/Theme.ts", "utf8");
  assert.match(theme, /fieldFocused: \{ borderColor: theme\.colors\.primaryAction \}/);
  const html = readFileSync("src/app/+html.tsx", "utf8");
  assert.match(html, /box-shadow: none !important/);
  assert.doesNotMatch(html, /box-shadow: 0 0 0/);
});
