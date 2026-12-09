import { fetchWithTimeout } from "@/lib/async-timeout";
import {
  buildScreenshotLocalizationPrompt,
  loadScreenshotLocalizationPrompt,
  type ScreenshotPromptInput,
} from "@/lib/gemini/screenshot-prompts";
import { wiroPost, type WiroCredentials } from "./client";
import { buildWiroRunPayload, type WiroParameterItem } from "./run-payload";
import {
  WIRO_TASK_POLL_INTERVAL_MS,
  WIRO_TASK_TIMEOUT_MS,
} from "./timeouts";

interface WiroToolDetailResponse {
  tool?: Array<{
    parameters?: Array<{ items?: WiroParameterItem[] }>;
  }>;
}

interface WiroRunResponse {
  taskid?: string;
  socketaccesstoken?: string;
}

interface WiroTaskOutput {
  url?: string;
  name?: string;
  contenttype?: string;
}

interface WiroTask {
  status?: string;
  pexit?: string;
  debugerror?: string;
  outputs?: WiroTaskOutput[];
}

interface WiroTaskDetailResponse {
  tasklist?: WiroTask[];
}

export interface GenerateWiroScreenshotInput extends ScreenshotPromptInput {
  credentials: WiroCredentials;
  /** `owner/model` slug, as stored in the Wiro settings. */
  model: string;
  sourceImageUrl: string;
}

export interface GeneratedWiroScreenshotResult {
  imageBase64: string;
  mimeType: string;
}

const TERMINAL_STATUSES = new Set(["task_postprocess_end", "task_cancel"]);
const IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp)(\?|$)/i;

function splitModelSlug(model: string): { owner: string; project: string } {
  const [owner, project] = model.split("/");
  if (!owner || !project) {
    throw new Error(`Invalid Wiro model "${model}". Re-select it in Settings.`);
  }
  return { owner, project };
}

async function loadModelParameters(
  credentials: WiroCredentials,
  owner: string,
  project: string
): Promise<WiroParameterItem[]> {
  const detail = await wiroPost<WiroToolDetailResponse>(
    credentials,
    "/Tool/Detail",
    { slugowner: owner, slugproject: project }
  );

  const items = (detail.tool?.[0]?.parameters ?? []).flatMap(
    (group) => group.items ?? []
  );
  if (items.length === 0) {
    throw new Error(`Wiro model ${owner}/${project} was not found.`);
  }
  return items;
}

async function waitForTask(
  credentials: WiroCredentials,
  taskToken: string
): Promise<WiroTask> {
  const deadline = Date.now() + WIRO_TASK_TIMEOUT_MS;

  while (Date.now() < deadline) {
    await new Promise((resolve) =>
      setTimeout(resolve, WIRO_TASK_POLL_INTERVAL_MS)
    );

    const detail = await wiroPost<WiroTaskDetailResponse>(
      credentials,
      "/Task/Detail",
      { tasktoken: taskToken }
    );
    const task = detail.tasklist?.[0];
    if (task?.status && TERMINAL_STATUSES.has(task.status)) return task;
  }

  throw new Error(
    `Wiro task timed out after ${Math.round(WIRO_TASK_TIMEOUT_MS / 1000)}s.`
  );
}

function pickImageOutput(task: WiroTask): WiroTaskOutput | undefined {
  const outputs = (task.outputs ?? []).filter((output) => output.url);
  return (
    outputs.find((output) => output.contenttype?.startsWith("image/")) ??
    outputs.find((output) => IMAGE_FILE_PATTERN.test(output.url ?? ""))
  );
}

async function downloadImage(
  output: WiroTaskOutput
): Promise<GeneratedWiroScreenshotResult> {
  const response = await fetchWithTimeout(output.url!, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to download Wiro output (${response.status}).`);
  }

  const headerType = response.headers.get("content-type")?.split(";")[0]?.trim();
  const mimeType = headerType?.startsWith("image/")
    ? headerType
    : output.contenttype?.startsWith("image/")
      ? output.contenttype
      : "image/png";

  return {
    imageBase64: Buffer.from(await response.arrayBuffer()).toString("base64"),
    mimeType,
  };
}

export async function generateWiroLocalizedScreenshot(
  input: GenerateWiroScreenshotInput
): Promise<GeneratedWiroScreenshotResult> {
  const { owner, project } = splitModelSlug(input.model);

  const [template, parameters] = await Promise.all([
    loadScreenshotLocalizationPrompt(),
    loadModelParameters(input.credentials, owner, project),
  ]);

  const payload = buildWiroRunPayload(parameters, {
    prompt: buildScreenshotLocalizationPrompt(template, input),
    imageUrl: input.sourceImageUrl,
    sourceWidth: input.sourceWidth,
    sourceHeight: input.sourceHeight,
  });

  const run = await wiroPost<WiroRunResponse>(
    input.credentials,
    `/Run/${encodeURIComponent(owner)}/${encodeURIComponent(project)}`,
    payload
  );
  if (!run.socketaccesstoken) {
    throw new Error("Wiro did not return a task token.");
  }

  const task = await waitForTask(input.credentials, run.socketaccesstoken);

  if (task.status === "task_cancel") {
    throw new Error("Wiro task was cancelled.");
  }
  if (task.pexit !== "0") {
    throw new Error(
      task.debugerror?.trim().slice(0, 300) || "Wiro image generation failed."
    );
  }

  const output = pickImageOutput(task);
  if (!output) {
    throw new Error("Wiro did not return an image.");
  }

  return downloadImage(output);
}
