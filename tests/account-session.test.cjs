const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
function fixture(response) {
  const cache = {};
  const calls = [];
  function load(file) {
    const exports = {};
    cache[file] = exports;
    vm.runInNewContext(
      ts.transpileModule(
        fs.readFileSync(path.join(__dirname, "..", file), "utf8"),
        { compilerOptions: { module: ts.ModuleKind.CommonJS } },
      ).outputText,
      {
        exports,
        AbortController,
        setTimeout,
        clearTimeout,
        process: {
          env: { EXPO_PUBLIC_API_URL: "https://example.invalid/dev" },
        },
        require: (name) =>
          name.endsWith("/diagnostics")
            ? { reportError() {} }
            : name.includes("developmentAccess")
              ? { developmentBrowserHeaders: () => ({}) }
              : (cache["src/services/api.ts"] ?? load("src/services/api.ts")),
        fetch: async (url, request) => {
          calls.push({ url, request });
          if (response instanceof Error) throw response;
          return response;
        },
      },
    );
    return exports;
  }
  return { account: load("src/services/accountSession.ts"), calls };
}
test("email and social tokens initialize accounts only through the authenticated API", async () => {
  const { account, calls } = fixture({
    ok: true,
    json: async () => ({
      user: { id: "account-uuid" },
      created: false,
      termsAccepted: false,
    }),
  });
  assert.equal(
    (await account.initializeAccount("verified-id-token")).user.id,
    "account-uuid",
  );
  assert.equal(calls[0].url, "https://example.invalid/dev/users/me/sync");
  assert.equal(
    calls[0].request.headers.Authorization,
    "Bearer verified-id-token",
  );
  assert.equal(calls[0].request.method, "POST");
});
test("backend 500, CORS/network failures, malformed responses and expired tokens show actionable signin errors", async () => {
  for (const response of [
    new TypeError("NetworkError when attempting to fetch resource"),
    { ok: false, status: 500, json: async () => ({}) },
    {
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("bad JSON");
      },
    },
  ]) {
    const { account } = fixture(response);
    await assert.rejects(
      account.initializeAccount("token"),
      (error) =>
        /Crimson Rhythm account/.test(error.message) &&
        !/NetworkError|HTTP|fetch resource/.test(error.message),
    );
  }
  for (const [status, message] of [
    [401, "expired"],
    [403, "account is unavailable"],
  ]) {
    const { account } = fixture({ ok: false, status });
    await assert.rejects(account.initializeAccount("token"), (e) =>
      e.message.includes(message),
    );
  }
});
