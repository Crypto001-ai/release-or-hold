import assert from "node:assert/strict";
import { test } from "node:test";
import { allowsSameOriginWrite } from "./same-origin";

function request(headers: Record<string, string>, url = "https://release-or-hold.apps.grok.bot/api/sales"): {
  url: string;
  headers: { get(name: string): string | null };
} {
  return { url, headers: { get: (name) => headers[name.toLowerCase()] ?? null } };
}

test("writes must come from this app", () => {
  assert.equal(
    allowsSameOriginWrite(
      request({
        "sec-fetch-site": "same-origin",
        origin: "https://release-or-hold.apps.grok.bot",
        host: "release-or-hold.apps.grok.bot",
      }),
    ),
    true,
  );
  assert.equal(
    allowsSameOriginWrite(
      request({
        origin: "https://release-or-hold.apps.grok.bot",
        "x-forwarded-host": "release-or-hold.apps.grok.bot",
      }),
    ),
    true,
  );
  assert.equal(
    allowsSameOriginWrite(
      request({
        "sec-fetch-site": "same-origin",
        origin: "https://evil.example",
        host: "release-or-hold.apps.grok.bot",
      }),
    ),
    false,
  );
  assert.equal(allowsSameOriginWrite(request({ "sec-fetch-site": "cross-site", origin: "https://release-or-hold.apps.grok.bot" })), false);
  assert.equal(allowsSameOriginWrite(request({ "sec-fetch-site": "none", origin: "https://release-or-hold.apps.grok.bot" })), false);
  assert.equal(allowsSameOriginWrite(request({ "sec-fetch-site": "same-origin", origin: "null" })), false);
  assert.equal(
    allowsSameOriginWrite(
      request(
        {
          "sec-fetch-site": "same-origin",
          origin: "https://release-or-hold.apps.grok.bot",
          host: "10.0.0.8",
        },
        "http://10.0.0.8/api/sales",
      ),
    ),
    true,
  );
  assert.equal(allowsSameOriginWrite(request({ origin: "https://evil.example" })), false);
  assert.equal(allowsSameOriginWrite(request({})), false);
});
