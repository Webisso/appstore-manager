import type {
  AppScreenshotSetDetail,
  LocalizationDetail,
} from "@/lib/apple/types";
import { PLAY_LISTING_LIMITS } from "./listing-limits";
import type { PlayStoreListing, PlayStoreListingSavePayload } from "./types";

/** `original` keeps the iPhone ratio; `9:16` pads to Play's featuring ratio. */
export type PhoneFit = "original" | "9:16";
export type PlayImageKind = "phone" | "tablet" | "icon";

export const PLAY_MAX_SCREENSHOTS = 8;
/** Play needs two screenshots to publish and four per tablet size. */
const PLAY_MIN_PHONE = 2;
const PLAY_MIN_TABLET = 4;

/** Play Console Help: languages a store listing can be translated into. */
const PLAY_LANGUAGES = (
  "af sq am ar hy-AM az-AZ bn-BD eu-ES be bg my-MM ca zh-HK zh-CN zh-TW hr " +
  "cs-CZ da-DK nl-NL en-AU en-CA en-US en-GB en-IN en-SG en-ZA et fil fi-FI " +
  "fr-CA fr-FR gl-ES ka-GE de-DE el-GR gu iw-IL hi-IN hu-HU is-IS id it-IT " +
  "ja-JP kn-IN kk km-KH ko-KR ky-KG lo-LA lv lt mk-MK ms-MY ms ml-IN mr-IN " +
  "mn-MN ne-NP no-NO fa fa-AE fa-AF fa-IR pl-PL pt-BR pt-PT pa ro rm ru-RU " +
  "sr si-LK sk sl es-419 es-ES es-US sw sv-SE ta-IN te-IN th tr-TR uk ur vi"
).split(" ");

/** Apple locales whose Play code cannot be derived from the language part. */
const LOCALE_OVERRIDES: Record<string, string> = {
  "zh-hans": "zh-CN",
  "zh-hant": "zh-TW",
  he: "iw-IL",
  "es-mx": "es-419",
};

/** Returns `null` when Google Play has no listing language for the locale. */
export function toPlayLanguage(appleLocale: string): string | null {
  const tag = appleLocale.replace(/_/g, "-").toLowerCase();
  const override = LOCALE_OVERRIDES[tag];
  if (override) return override;

  const exact = PLAY_LANGUAGES.find((code) => code.toLowerCase() === tag);
  if (exact) return exact;

  const base = tag.split("-")[0];
  const sameLanguage = PLAY_LANGUAGES.filter(
    (code) => code.toLowerCase().split("-")[0] === base
  );
  const bare = sameLanguage.find((code) => !code.includes("-"));
  if (bare) return bare;
  return sameLanguage.length === 1 ? sameLanguage[0] : null;
}

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\r\n?/g, "\n").trim();
}

/** Shortens at a word boundary where the script has one. */
export function truncateText(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const cut = Array.from(value).reduce(
    (text, char) =>
      text.length + char.length <= limit - 1 ? text + char : text,
    ""
  );
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,.;:–—-]+$/u, "")}…`;
}

const APPLE_TERMS =
  /(?<![A-Za-z])(App Store|iTunes|iPhone|iPad|iPod|iCloud|iOS|iPadOS|macOS|Apple(?: (?:ID|Watch|Pay|Music|Health))?|Face ID|Touch ID|Siri|AirDrop|AirPlay|Game Center|TestFlight)(?![A-Za-z])/gi;

/** Apple-only wording that reads wrong (or gets flagged) on Google Play. */
export function findAppleTerms(...texts: string[]): string[] {
  const found = new Map<string, string>();
  for (const match of texts.join("\n").matchAll(APPLE_TERMS)) {
    const key = match[0].toLowerCase();
    if (!found.has(key)) found.set(key, match[0]);
  }
  return [...found.values()];
}

/**
 * The App Store returns sets for old devices too; the largest images are the
 * ones Apple scales down for every other device.
 */
export function pickScreenshotUrls(
  sets: AppScreenshotSetDetail[],
  category: "iphone" | "ipad"
): string[] {
  const area = (set: AppScreenshotSetDetail) =>
    (set.screenshots[0]?.width ?? 0) * (set.screenshots[0]?.height ?? 0);

  const best = sets
    .filter((set) => set.deviceCategory === category && set.screenshots.length)
    .sort((a, b) => area(b) - area(a))[0];
  return best?.screenshots.flatMap((shot) => shot.imageUrl ?? []) ?? [];
}

export interface TransferOptions {
  text: boolean;
  phone: boolean;
  tablet: boolean;
  icon: boolean;
  phoneFit: PhoneFit;
}

export interface TransferItem {
  appleLocale: string;
  /** Empty when Google Play does not support the locale. */
  language: string;
  listing?: PlayStoreListingSavePayload;
  phoneUrls: string[];
  tabletUrls: string[];
  iconUrl?: string;
  /** An existing listing with text will be overwritten. */
  overwrites: boolean;
  warnings: string[];
  /** Set when this locale cannot be transferred at all. */
  blocked?: string;
}

export interface TransferSource {
  appName: string;
  primaryLocale?: string;
  iconUrl?: string;
  localizations: LocalizationDetail[];
  /** Screenshot sets by Apple locale. */
  screenshots: Record<string, AppScreenshotSetDetail[]>;
}

export interface TransferTarget {
  defaultLanguage: string;
  listings: PlayStoreListing[];
}

export function buildTransferPlan(
  source: TransferSource,
  target: TransferTarget,
  options: TransferOptions
): TransferItem[] {
  const primary =
    source.localizations.find((loc) => loc.locale === source.primaryLocale) ??
    source.localizations[0];
  const primarySets = primary ? (source.screenshots[primary.locale] ?? []) : [];
  const primaryIsDefault =
    primary !== undefined &&
    toPlayLanguage(primary.locale) === target.defaultLanguage;
  const usedLanguages = new Set<string>();

  const plan = source.localizations.map((loc): TransferItem => {
    const language = toPlayLanguage(loc.locale);
    const item: TransferItem = {
      appleLocale: loc.locale,
      language: language ?? "",
      phoneUrls: [],
      tabletUrls: [],
      overwrites: false,
      warnings: [],
    };

    if (!language) {
      return { ...item, blocked: "Google Play does not support this language" };
    }
    if (usedLanguages.has(language)) {
      return { ...item, blocked: `${language} is already filled by another locale` };
    }
    usedLanguages.add(language);

    const existing = target.listings.find((l) => l.language === language);

    if (options.text) {
      const fullDescription = clean(loc.description);
      if (!fullDescription) {
        return { ...item, blocked: "No description on the App Store" };
      }

      const title = clean(loc.name) || clean(primary?.name) || source.appName;
      const short =
        clean(loc.subtitle) ||
        (fullDescription.split("\n").find((line) => line.trim()) ?? "").trim();
      if (!clean(loc.subtitle)) {
        item.warnings.push("No subtitle — short description taken from the description");
      }

      item.listing = {
        language,
        title: truncateText(title, PLAY_LISTING_LIMITS.title),
        shortDescription: truncateText(
          short,
          PLAY_LISTING_LIMITS.shortDescription
        ),
        fullDescription: truncateText(
          fullDescription,
          PLAY_LISTING_LIMITS.fullDescription
        ),
        // Saving replaces the whole listing, so keep the promo video.
        video: existing?.video,
      };
      item.overwrites = Boolean(
        existing?.shortDescription || existing?.fullDescription
      );

      const terms = findAppleTerms(title, short, fullDescription);
      if (terms.length > 0) {
        item.warnings.push(`Mentions ${terms.join(", ")}`);
      }
    } else if (!existing) {
      return { ...item, blocked: "No Play listing yet — turn on texts" };
    }

    const ownSets = source.screenshots[loc.locale] ?? [];
    const collect = (category: "iphone" | "ipad", label: string) => {
      const own = pickScreenshotUrls(ownSets, category);
      // Both stores fall back to the default language's images. Copy them only
      // when the two stores' default languages differ.
      const inherited = own.length === 0 && !primaryIsDefault;
      const urls = inherited ? pickScreenshotUrls(primarySets, category) : own;
      if (urls.length > PLAY_MAX_SCREENSHOTS) {
        item.warnings.push(
          `Only the first ${PLAY_MAX_SCREENSHOTS} of ${urls.length} ${label} screenshots fit`
        );
      }
      const minimum = category === "iphone" ? PLAY_MIN_PHONE : PLAY_MIN_TABLET;
      if (urls.length > 0 && urls.length < minimum) {
        item.warnings.push(`Google Play wants at least ${minimum} ${label} screenshots`);
      }
      return urls.slice(0, PLAY_MAX_SCREENSHOTS);
    };
    if (options.phone) item.phoneUrls = collect("iphone", "phone");
    if (options.tablet) item.tabletUrls = collect("ipad", "tablet");

    if (options.icon && language === target.defaultLanguage) {
      item.iconUrl = source.iconUrl;
    }

    if (
      !item.listing &&
      !item.iconUrl &&
      item.phoneUrls.length + item.tabletUrls.length === 0
    ) {
      return { ...item, blocked: "Nothing to transfer" };
    }
    return item;
  });

  // Default language first: the other listings fall back to it.
  return plan.sort(
    (a, b) =>
      Number(b.language === target.defaultLanguage) -
      Number(a.language === target.defaultLanguage)
  );
}

/** Asks Apple's CDN for a larger rendition of the listing icon. */
export function toLargeIconUrl(iconUrl: string): string {
  return iconUrl.replace(/\/\d+x\d+(?=[^/]*$)/, "/1024x1024");
}
