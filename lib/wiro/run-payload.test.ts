import { describe, expect, it } from "vitest";
import { buildWiroRunPayload, type WiroParameterItem } from "./run-payload";

const input = {
  prompt: "Localize this screenshot",
  imageUrl: "https://example.com/source.png",
  sourceWidth: 1290,
  sourceHeight: 2796,
};

const prompt: WiroParameterItem = {
  id: "prompt",
  type: "textarea",
  required: true,
  defaultvalue: "sample prompt",
};

describe("buildWiroRunPayload", () => {
  it("sends the source as a combinefileinput array and matches the input ratio", () => {
    const payload = buildWiroRunPayload(
      [
        { id: "inputImage", type: "combinefileinput", defaultvalue: ["https://cdn/sample.png"] },
        prompt,
        {
          id: "aspectRatio",
          type: "select",
          defaultvalue: "1:1",
          options: [{ value: "match_input_image" }, { value: "1:1" }],
        },
        { id: "safetySetting", type: "select", defaultvalue: "OFF" },
        { id: "seed", type: "number", defaultvalue: "" },
      ],
      input
    );

    expect(payload).toEqual({
      inputImage: [input.imageUrl],
      prompt: input.prompt,
      aspectRatio: "match_input_image",
      safetySetting: "OFF",
    });
  });

  it("picks the closest ratio when the model cannot match the input", () => {
    const payload = buildWiroRunPayload(
      [
        { id: "inputImage", type: "combinefileinput" },
        { id: "inputImageMask", type: "combinefileinput" },
        prompt,
        {
          id: "ratio",
          type: "select",
          required: true,
          defaultvalue: "1:1",
          options: [{ value: "1:1" }, { value: "2:3" }, { value: "9:16" }, { value: "16:9" }],
        },
      ],
      input
    );

    expect(payload.ratio).toBe("9:16");
    expect(payload).not.toHaveProperty("inputImageMask");
  });

  it("derives width and height from the source proportions", () => {
    const payload = buildWiroRunPayload(
      [
        { id: "inputImage", type: "combinefileinput" },
        prompt,
        { id: "width", type: "number", defaultvalue: "1024" },
        { id: "height", type: "number", defaultvalue: "1024" },
      ],
      input
    );

    expect(payload.height).toBe(1024);
    expect(payload.width).toBe(480);
  });

  it("uses the Url field for single file inputs", () => {
    const payload = buildWiroRunPayload(
      [{ id: "inputImage", type: "fileinput" }, prompt],
      input
    );

    expect(payload.inputImage).toBe("");
    expect(payload.inputImageUrl).toBe(input.imageUrl);
  });

  it("rejects models without a reference image input", () => {
    expect(() => buildWiroRunPayload([prompt], input)).toThrow(
      /reference image/
    );
  });
});
