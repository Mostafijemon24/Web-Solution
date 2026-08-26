import net from "net";
import tls from "tls";
import { dnsRecordsEqual, hostnameOf } from "./classify";
import { PROVIDER_TIMEOUT_MS, withDeadline } from "./timeouts";

export type DnsBundle = {
  A: string[];
  AAAA: string[];
  CNAME: string[];
  MX: string[];
  NS: string[];
  TXT: string[];
  spf: string | null;
  dmarc: string | null;
  dkim: string | null;
};

async function resolveBundle(host: string): Promise<DnsBundle> {
  const ip = net.isIP(host);
  if (ip) {
    return {
      A: ip === 4 ? [host] : [],
      AAAA: ip === 6 ? [host] : [],
      CNAME: [],
      MX: [],
      NS: [],
      TXT: [],
      spf: null,
      dmarc: null,
      dkim: null,
    };
  }
  const dns = await import("dns").then((m) => m.promises);
  const A = await dns.resolve4(host).catch(() => [] as string[]);
  const AAAA = await dns.resolve6(host).catch(() => [] as string[]);
  const CNAME = await dns.resolveCname(host).catch(() => [] as string[]);
  const MX = (await dns.resolveMx(host).catch(() => [] as { exchange: string; priority: number }[])).map(
    (m) => `${m.priority} ${m.exchange}`,
  );
  const NS = await dns.resolveNs(host).catch(() => [] as string[]);
  const txt = await dns.resolveTxt(host).catch(() => [] as string[][]);
  const TXT = txt.map((t) => t.join(""));
  const spf = TXT.find((t) => t.startsWith("v=spf1")) || null;
  let dmarc: string | null = null;
  try {
    const d = await dns.resolveTxt(`_dmarc.${host}`);
    dmarc = d.map((t) => t.join("")).find((t) => t.includes("v=DMARC1")) || null;
  } catch {
    dmarc = null;
  }
  let dkim: string | null = null;
  try {
    const d = await dns.resolveTxt(`default._domainkey.${host}`);
    dkim = d.map((t) => t.join("")).find((t) => /v=DKIM1/i.test(t)) || null;
  } catch {
    dkim = null;
  }
  return { A, AAAA, CNAME, MX, NS, TXT, spf, dmarc, dkim };
}

export async function resolveDns(url: string): Promise<DnsBundle> {
  const host = hostnameOf(url);
  return withDeadline("dns", PROVIDER_TIMEOUT_MS.dns, () => resolveBundle(host));
}

export function dnsChanged(prev: unknown, next: DnsBundle) {
  return !dnsRecordsEqual(prev, { A: next.A, AAAA: next.AAAA, CNAME: next.CNAME, MX: next.MX, NS: next.NS, TXT: next.TXT });
}

export async function smtpConnect(
  mxHost: string,
  timeoutMs: number = PROVIDER_TIMEOUT_MS.smtp,
): Promise<{ ok: boolean; tlsOk: boolean; banner?: string; error?: string; timedOut?: boolean }> {
  const host = mxHost.replace(/\.$/, "");
  return new Promise((resolve) => {
    let buf = "";
    let stage: "greeting" | "ehlo" | "starttls" | "done" = "greeting";
    let finished = false;
    let socket: net.Socket | null = null;
    let secure: tls.TLSSocket | null = null;
    const finish = (r: { ok: boolean; tlsOk: boolean; banner?: string; error?: string; timedOut?: boolean }) => {
      if (finished) return;
      finished = true;
      clearTimeout(wall);
      try {
        secure?.destroy();
      } catch {
        /* ignore */
      }
      try {
        socket?.destroy();
      } catch {
        /* ignore */
      }
      resolve(r);
    };
    const wall = setTimeout(() => finish({ ok: false, tlsOk: false, error: "TIMEOUT", timedOut: true }), timeoutMs);
    socket = net.connect({ host, port: 25 });
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => finish({ ok: false, tlsOk: false, error: "TIMEOUT", timedOut: true }));
    socket.on("error", (err) => finish({ ok: false, tlsOk: false, error: err.message }));
    socket.on("data", (chunk) => {
      if (finished) return;
      buf += chunk.toString("utf8");
      if (stage === "greeting" && /^220 /m.test(buf)) {
        stage = "ehlo";
        socket?.write("EHLO websolution.monitor\r\n");
        return;
      }
      if (stage === "ehlo" && /^250 /m.test(buf)) {
        if (/STARTTLS/i.test(buf)) {
          stage = "starttls";
          socket?.write("STARTTLS\r\n");
          return;
        }
        finish({ ok: true, tlsOk: false, banner: buf.slice(0, 200) });
        return;
      }
      if (stage === "starttls") {
        const last = buf
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-1)[0];
        if (last && /^220 /.test(last)) {
          stage = "done";
          secure = tls.connect({ socket: socket!, servername: host, rejectUnauthorized: false }, () => {
            finish({ ok: true, tlsOk: true, banner: buf.slice(0, 200) });
          });
          secure.setTimeout(timeoutMs);
          secure.on("timeout", () => finish({ ok: true, tlsOk: false, banner: buf.slice(0, 200), error: "TLS handshake timeout" }));
          secure.on("error", () => finish({ ok: true, tlsOk: false, banner: buf.slice(0, 200) }));
        }
      }
    });
  });
}
