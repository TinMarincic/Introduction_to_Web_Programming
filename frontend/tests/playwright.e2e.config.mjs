import base from "./playwright.config.mjs";
import { defineConfig } from "@playwright/test";

export default defineConfig({ ...base, testDir: "./e2e", workers: 1, fullyParallel: false, timeout: 60000 });
