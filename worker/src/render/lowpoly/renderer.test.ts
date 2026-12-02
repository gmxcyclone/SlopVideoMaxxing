import { afterAll } from "vitest";
import { join } from "node:path";
import { rendererContract } from "@svm/engine/testing";
import { LowPolyRenderer } from "./renderer.js";
import { OUT_DIR } from "../../env.js";

const r = new LowPolyRenderer();
rendererContract("LowPolyRenderer", () => r, { workDir: join(OUT_DIR, "test-lowpoly"), sceneIndex: 3 });
afterAll(() => r.shutdown());
