"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  IconArrowBackUp,
  IconBrush,
  IconColorPicker,
  IconEraser,
  IconTrash,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export interface PaintStroke {
  /** `null` erases earlier strokes. */
  color: string | null;
  /** Diameter in image pixels, like the points. */
  size: number;
  points: Array<{ x: number; y: number }>;
}

type Tool = "brush" | "eraser" | "pick";

const ZOOM_STEPS = [1, 1.5, 2, 3, 4];

/** Draws `stroke` from point `from` on; a single point becomes a dot. */
function drawStroke(
  context: CanvasRenderingContext2D,
  stroke: PaintStroke,
  from = 0
) {
  const [first, ...rest] = stroke.points.slice(from);
  if (!first) return;
  context.save();
  context.globalCompositeOperation = stroke.color
    ? "source-over"
    : "destination-out";
  context.strokeStyle = stroke.color ?? "#000";
  context.lineWidth = stroke.size;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  context.moveTo(first.x, first.y);
  for (const point of rest.length > 0 ? rest : [first]) {
    context.lineTo(point.x, point.y);
  }
  context.stroke();
  context.restore();
}

function drawStrokes(canvas: HTMLCanvasElement, strokes: PaintStroke[]) {
  const context = canvas.getContext("2d")!;
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (const stroke of strokes) drawStroke(context, stroke);
}

/** The paint alone, as a transparent PNG the size of the screenshot. */
export function renderPaintLayer(
  strokes: PaintStroke[],
  width: number,
  height: number
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  drawStrokes(canvas, strokes);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Could not save the paint.")),
      "image/png"
    )
  );
}

export function ScreenshotPainter({
  imageUrl,
  width,
  height,
  strokes,
  onChange,
}: {
  /** Must be same-origin, so the colour picker can read its pixels. */
  imageUrl: string;
  width: number;
  height: number;
  strokes: PaintStroke[];
  onChange: (strokes: PaintStroke[]) => void;
}) {
  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState("#ffffff");
  const [size, setSize] = useState(() => Math.round(width * 0.05));
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const activeStroke = useRef<PaintStroke | null>(null);

  useEffect(() => {
    if (canvasRef.current) drawStrokes(canvasRef.current, strokes);
  }, [strokes, width, height]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "z" || event.shiftKey) return;
      if (!event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      if (!activeStroke.current) onChange(strokes.slice(0, -1));
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [strokes, onChange]);

  function toImagePoint(event: { clientX: number; clientY: number }) {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
  }

  function pickColor(event: PointerEvent) {
    const { x, y } = toImagePoint(event);
    const pixel = document.createElement("canvas");
    pixel.width = 1;
    pixel.height = 1;
    const context = pixel.getContext("2d")!;
    const left = -Math.min(width - 1, Math.max(0, Math.floor(x)));
    const top = -Math.min(height - 1, Math.max(0, Math.floor(y)));
    context.drawImage(imageRef.current!, left, top, width, height);
    context.drawImage(canvasRef.current!, left, top);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    setColor(
      `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`
    );
    setTool("brush");
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || activeStroke.current) return;
    if (tool === "pick") {
      pickColor(event);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    activeStroke.current = {
      color: tool === "eraser" ? null : color,
      size,
      points: [toImagePoint(event)],
    };
    drawStroke(event.currentTarget.getContext("2d")!, activeStroke.current);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const cursor = cursorRef.current;
    if (cursor) {
      const point = toImagePoint(event);
      cursor.style.left = `${(point.x / width) * 100}%`;
      cursor.style.top = `${(point.y / height) * 100}%`;
    }

    const stroke = activeStroke.current;
    if (!stroke) return;
    const from = stroke.points.length - 1;
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length > 0 ? samples : [event]) {
      stroke.points.push(toImagePoint(sample));
    }
    drawStroke(event.currentTarget.getContext("2d")!, stroke, from);
  }

  function finishStroke() {
    if (!activeStroke.current) return;
    onChange([...strokes, activeStroke.current]);
    activeStroke.current = null;
  }

  const toolButton = (value: Tool, label: string, Icon: typeof IconBrush) => (
    <Button
      type="button"
      size="sm"
      variant={tool === value ? "default" : "outline"}
      aria-pressed={tool === value}
      onClick={() => setTool(value)}
    >
      <Icon className="size-4" />
      {label}
    </Button>
  );
  const zoomIndex = ZOOM_STEPS.indexOf(zoom);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border/60 bg-muted/10 px-3 py-2">
        <div className="flex items-center gap-2">
          <Label htmlFor="paint-color" className="text-xs">
            Color
          </Label>
          <input
            id="paint-color"
            type="color"
            value={color}
            onChange={(event) => {
              setColor(event.target.value);
              setTool("brush");
            }}
            className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5"
          />
          <span className="font-mono text-[11px] text-muted-foreground">
            {color}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {toolButton("brush", "Brush", IconBrush)}
          {toolButton("eraser", "Eraser", IconEraser)}
          {toolButton("pick", "Pick from image", IconColorPicker)}
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="paint-size" className="text-xs">
            Size
          </Label>
          <input
            id="paint-size"
            type="range"
            min={2}
            max={Math.round(width * 0.4)}
            value={size}
            onChange={(event) => setSize(Number(event.target.value))}
            className="w-32 accent-foreground"
          />
          <span className="w-12 text-[11px] tabular-nums text-muted-foreground">
            {size}px
          </span>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="Zoom out"
            disabled={zoomIndex === 0}
            onClick={() => setZoom(ZOOM_STEPS[zoomIndex - 1])}
          >
            <IconZoomOut className="size-4" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="Zoom in"
            disabled={zoomIndex === ZOOM_STEPS.length - 1}
            onClick={() => setZoom(ZOOM_STEPS[zoomIndex + 1])}
          >
            <IconZoomIn className="size-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={strokes.length === 0}
            onClick={() => onChange(strokes.slice(0, -1))}
          >
            <IconArrowBackUp className="size-4" />
            Undo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={strokes.length === 0}
            onClick={() => onChange([])}
          >
            <IconTrash className="size-4" />
            Clear
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-auto rounded-lg border border-border/60 bg-muted/30 [container-type:size]">
        <div
          className="group relative m-auto shrink-0 overflow-hidden"
          style={{
            width: `calc(min(100cqw, 100cqh * ${width / height}) * ${zoom})`,
            aspectRatio: `${width} / ${height}`,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imageRef}
            src={imageUrl}
            alt="Screenshot being edited"
            draggable={false}
            className="pointer-events-none absolute inset-0 size-full"
          />
          <canvas
            ref={canvasRef}
            width={width}
            height={height}
            aria-label="Paint area"
            className={`absolute inset-0 size-full touch-none ${tool === "pick" ? "cursor-crosshair" : "cursor-none"}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          />
          {tool !== "pick" && (
            <div
              ref={cursorRef}
              className="pointer-events-none absolute hidden aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border border-white shadow-[0_0_0_1px_black] group-hover:block"
              style={{ width: `${(size / width) * 100}%` }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
