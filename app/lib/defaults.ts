// The app's bundled defaults (res/raw/line_options.json and bus_models.json).
import defaultLines from "./data/line_options.json";
import defaultModels from "./data/bus_models.json";
import type { LineOption } from "./types";

export const DEFAULT_LINES: LineOption[] = defaultLines.lines;
export const DEFAULT_MODELS: string[] = defaultModels.models;
