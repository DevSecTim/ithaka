import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const allowed = new Set(["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]);

function distDir(): string {
  const candidates = [
    join(process.cwd(), "node_modules/maplibre-gl/dist"),
    join(process.cwd(), "../../node_modules/maplibre-gl/dist"),
  ];
  return candidates.find((dir) => existsSync(join(dir, "maplibre-gl-worker.mjs"))) ?? candidates[0]!;
}

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (typeof file !== "string" || !allowed.has(file)) {
    return new Response("Not found", { status: 404 });
  }
  const body = await readFile(join(distDir(), file));
  return new Response(body, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
