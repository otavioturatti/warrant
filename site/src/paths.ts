/** Where the page and its archive live in the repository (Node only). */

import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = resolve(SITE_DIR, "..");
export const ARCHIVE_PATH = join(SITE_DIR, "data", "archive.js");
export const APP_PATH = join(SITE_DIR, "app.js");
export const PAGE_PATH = join(SITE_DIR, "index.html");
