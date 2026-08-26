import net from "net";
import { parse } from "tldts";
import { hostnameOf } from "./classify";

/** Hostname the website was configured with (no scheme, lowercase). */
export function requestedHostnameOf(urlOrHost: string): string {
  const host = hostnameOf(urlOrHost).toLowerCase().replace(/\.$/, "");
  return host;
}

/**
 * Registrable (eTLD+1) domain from the Public Suffix List.
 * www.example.com → example.com
 * websolution.avonixai.com → avonixai.com
 * sub.example.co.uk → example.co.uk
 */
export function registrableDomainOf(urlOrHost: string): string | null {
  const host = requestedHostnameOf(urlOrHost);
  if (!host || net.isIP(host)) return null;
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) return null;
  const parsed = parse(host, { allowPrivateDomains: false, detectIp: true });
  if (!parsed.domain) return null;
  return parsed.domain.toLowerCase();
}
