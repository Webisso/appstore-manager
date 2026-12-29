import { appleFetch } from "./client";
import type {
  AppInfoLocalizationAttributes,
  AppleCredentials,
  AppStoreVersionLocalizationAttributes,
  JsonApiResponse,
  LocalizationDetail,
  LocalizationSavePayload,
} from "./types";

const URL_ATTRIBUTES = new Set(["privacyPolicyUrl", "supportUrl", "marketingUrl"]);

/** Undefined attributes are left untouched; Apple only accepts null, not "", to clear a URL. */
function buildPatchBody<T extends string>(
  type: T,
  id: string,
  attributes: Record<string, string | undefined>
) {
  const cleaned = Object.fromEntries(
    Object.entries(attributes)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, URL_ATTRIBUTES.has(k) ? v?.trim() || null : v])
  );

  return {
    data: {
      type,
      id,
      attributes: cleaned,
    },
  };
}

export async function updateAppInfoLocalization(
  credentials: AppleCredentials,
  id: string,
  attributes: Pick<
    AppInfoLocalizationAttributes,
    "name" | "subtitle" | "privacyPolicyUrl"
  >
): Promise<void> {
  await appleFetch(
    credentials,
    `/appInfoLocalizations/${id}`,
    {
      method: "PATCH",
      body: buildPatchBody("appInfoLocalizations", id, attributes),
    }
  );
}

export async function updateVersionLocalization(
  credentials: AppleCredentials,
  id: string,
  attributes: Partial<
    Pick<
      AppStoreVersionLocalizationAttributes,
      "description" | "keywords" | "whatsNew" | "supportUrl" | "marketingUrl"
    >
  >
): Promise<void> {
  await appleFetch(
    credentials,
    `/appStoreVersionLocalizations/${id}`,
    {
      method: "PATCH",
      body: buildPatchBody("appStoreVersionLocalizations", id, attributes),
    }
  );
}

export async function createVersionLocalization(
  credentials: AppleCredentials,
  versionId: string,
  locale: string,
  attributes: Partial<
    Pick<
      AppStoreVersionLocalizationAttributes,
      "description" | "keywords" | "whatsNew" | "supportUrl" | "marketingUrl"
    >
  >
): Promise<string> {
  const response = await appleFetch<
    JsonApiResponse<AppStoreVersionLocalizationAttributes>
  >(credentials, "/appStoreVersionLocalizations", {
    method: "POST",
    body: {
      data: {
        type: "appStoreVersionLocalizations",
        attributes: {
          locale,
          ...Object.fromEntries(
            Object.entries(attributes).filter(([, v]) => v !== undefined && v !== "")
          ),
        },
        relationships: {
          appStoreVersion: {
            data: { type: "appStoreVersions", id: versionId },
          },
        },
      },
    },
  });

  const resource = Array.isArray(response.data)
    ? response.data[0]
    : response.data;

  if (!resource?.id) {
    throw new Error("Failed to create version localization.");
  }

  return resource.id;
}

export async function updatePrivacyPolicyOnly(
  credentials: AppleCredentials,
  id: string,
  privacyPolicyUrl: string
): Promise<void> {
  await appleFetch(credentials, `/appInfoLocalizations/${id}`, {
    method: "PATCH",
    body: buildPatchBody("appInfoLocalizations", id, { privacyPolicyUrl }),
  });
}

export async function updateVersionUrlsOnly(
  credentials: AppleCredentials,
  id: string,
  supportUrl: string,
  marketingUrl: string
): Promise<void> {
  await updateVersionLocalization(credentials, id, {
    supportUrl,
    marketingUrl,
  });
}

export async function updateWhatsNewOnly(
  credentials: AppleCredentials,
  id: string,
  whatsNew: string
): Promise<void> {
  await updateVersionLocalization(credentials, id, { whatsNew });
}

export async function saveWhatsNewOnly(
  credentials: AppleCredentials,
  payload: {
    locale: string;
    versionLocalizationId?: string;
    versionId?: string;
    whatsNew: string;
  }
): Promise<{ locale: string; versionLocalizationId: string; whatsNew: string }> {
  const { locale, versionLocalizationId, versionId, whatsNew } = payload;

  if (versionLocalizationId) {
    await updateWhatsNewOnly(credentials, versionLocalizationId, whatsNew);
    return { locale, versionLocalizationId, whatsNew };
  }

  if (versionId) {
    const newVersionLocalizationId = await createVersionLocalization(
      credentials,
      versionId,
      locale,
      { whatsNew }
    );
    return {
      locale,
      versionLocalizationId: newVersionLocalizationId,
      whatsNew,
    };
  }

  throw new Error("Version localization ID or version ID is required.");
}

export async function saveLocalization(
  credentials: AppleCredentials,
  payload: LocalizationSavePayload,
  versionId?: string
): Promise<LocalizationDetail> {
  const {
    locale,
    appInfoLocalizationId,
    versionLocalizationId,
    name,
    subtitle,
    privacyPolicyUrl,
    description,
    keywords,
    whatsNew,
    supportUrl,
    marketingUrl,
    includeWhatsNew = true,
  } = payload;

  let newVersionLocalizationId = versionLocalizationId;

  if (appInfoLocalizationId) {
    await updateAppInfoLocalization(credentials, appInfoLocalizationId, {
      name: name ?? "",
      subtitle: subtitle ?? "",
      privacyPolicyUrl,
    });
  }

  const versionAttributes: Partial<
    Pick<
      AppStoreVersionLocalizationAttributes,
      "description" | "keywords" | "whatsNew" | "supportUrl" | "marketingUrl"
    >
  > = {
    description: description ?? "",
    keywords: keywords ?? "",
    supportUrl,
    marketingUrl,
  };

  if (includeWhatsNew) {
    versionAttributes.whatsNew = whatsNew ?? "";
  }

  if (versionLocalizationId) {
    await updateVersionLocalization(
      credentials,
      versionLocalizationId,
      versionAttributes
    );
  } else if (versionId) {
    newVersionLocalizationId = await createVersionLocalization(
      credentials,
      versionId,
      locale,
      versionAttributes
    );
  }

  return {
    locale,
    appInfoLocalizationId,
    versionLocalizationId: newVersionLocalizationId,
    name,
    subtitle,
    privacyPolicyUrl,
    description,
    keywords,
    supportUrl,
    marketingUrl,
    ...(includeWhatsNew ? { whatsNew } : {}),
  };
}
