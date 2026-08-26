import { describe, expect, it } from "vitest";
import { buildAgentPluginZip, PLUGIN_ENTRY, zipStore } from "@/lib/wordpress-plugin-zip";

describe("wordpress plugin zip", () => {
  it("stores a file WordPress can unpack", () => {
    const data = Buffer.from("<?php // test");
    const zip = zipStore([{ name: PLUGIN_ENTRY, data }]);
    expect(zip.subarray(0, 4).toString("binary")).toBe("PK\u0003\u0004");
    expect(zip.includes(Buffer.from(PLUGIN_ENTRY))).toBe(true);
    expect(zip.includes(data)).toBe(true);
  });

  it("builds the real agent zip from disk", () => {
    const zip = buildAgentPluginZip();
    expect(zip.length).toBeGreaterThan(500);
    expect(zip.includes(Buffer.from("Plugin Name: Web Solution Monitoring Agent"))).toBe(true);
    expect(zip.includes(Buffer.from(PLUGIN_ENTRY))).toBe(true);
  });
});
