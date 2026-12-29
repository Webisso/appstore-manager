import { beforeEach, describe, expect, it, vi } from "vitest";
import { appleFetch } from "./client";
import { saveLocalization } from "./localizations";

vi.mock("./client", () => ({ appleFetch: vi.fn() }));

const CREDENTIALS = { issuerId: "i", keyId: "k", privateKey: "p" };
const IDS = { locale: "ar-SA", appInfoLocalizationId: "a", versionLocalizationId: "v" };

function sentAttributes() {
  return vi.mocked(appleFetch).mock.calls.map(
    ([, , options]) =>
      (options?.body as { data: { attributes: Record<string, unknown> } }).data
        .attributes
  );
}

describe("saveLocalization URLs", () => {
  beforeEach(() => vi.mocked(appleFetch).mockReset());

  it("leaves URLs untouched when the caller does not send them", async () => {
    await saveLocalization(CREDENTIALS, { ...IDS, name: "App" });
    for (const attributes of sentAttributes()) {
      expect(Object.keys(attributes).filter((k) => k.endsWith("Url"))).toEqual([]);
    }
  });

  it("clears an emptied URL with null instead of an empty string", async () => {
    await saveLocalization(CREDENTIALS, {
      ...IDS,
      privacyPolicyUrl: "",
      supportUrl: "https://example.com",
      marketingUrl: "",
    });
    const [info, version] = sentAttributes();
    expect(info.privacyPolicyUrl).toBeNull();
    expect(version).toMatchObject({
      supportUrl: "https://example.com",
      marketingUrl: null,
    });
  });
});
