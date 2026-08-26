import { UAParser } from "ua-parser-js";

export function parseUa(ua?: string | null) {
  const p = new UAParser(ua || "");
  const b = p.getBrowser();
  const os = p.getOS();
  const d = p.getDevice();
  return {
    browser: [b.name, b.version].filter(Boolean).join(" ") || "Unknown",
    os: [os.name, os.version].filter(Boolean).join(" ") || "Unknown",
    device: d.model || d.type || "Desktop",
  };
}
