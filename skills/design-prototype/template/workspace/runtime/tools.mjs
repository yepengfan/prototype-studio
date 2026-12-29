// Lets the skill's scripts load build tools from this workspace's node_modules.
export * as vite from "vite";
export { default as react } from "@vitejs/plugin-react";
export { default as tailwind } from "@tailwindcss/vite";
export { default as typescript } from "typescript";
export { chromium } from "playwright-core";
