import net from "net";
import tls from "tls";
import { dnsRecordsEqual, hostnameOf } from "./classify";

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

export async function resolveDns(url: string): Promise<DnsBundle> {
  const host = hostnameOf(url);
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

export function dnsChanged(prev: unknown, next: DnsBundle) {
  return !dnsRecordsEqual(prev, { A: next.A, AAAA: next.AAAA, CNAME: next.CNAME, MX: next.MX, NS: next.NS, TXT: next.TXT });
}

export async function smtpConnect(mxHost: string, timeoutMs = 8000): Promise<{ ok: boolean; tlsOk: boolean; banner?: string; error?: string }> {
  const host = mxHost.replace(/\.$/, "");
  return new Promise((resolve) => {
    const socket = net.connect({ host, port: 25 }, () => undefined);
    let buf = "";
    let done = false;
    const finish = (r: { ok: boolean; tlsOk: boolean; banner?: string; error?: string }) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(r);
    };
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => finish({ ok: false, tlsOk: false, error: "SMTP timeout" }));
    socket.on("error", (err) => finish({ ok: false, tlsOk: false, error: err.message }));
    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (/^220 /m.test(buf) && !buf.includes("EHLO ")) {
        socket.write("EHLO websolution.monitor\r\n");
        return;
      }
      if (/^250[\s-]/m.test(buf) && /STARTTLS/i.test(buf)) {
        socket.write("STARTTLS\r\n");
        return;
      }
      if (/^220 /m.test(buf) && /STARTTLS/i.test(buf.split("\n").slice(-3).join("\n"))) {
        const secure = tls.connect({ socket, servername: host, rejectUnauthorized: false }, () => {
          finish({ ok: true, tlsOk: true, banner: buf.slice(0, 200) });
          secure.end();
        });
        secure.on("error", () => finish({ ok: true, tlsOk: false, banner: buf.slice(0, 200) }));
        return;
      }
      if (/^250[\s-]/m.test(buf) && buf.includes("EHLO")) {
        finish({ ok: true, tlsOk: /STARTTLS/i.test(buf), banner: buf.slice(0, 200) });
      }
    });
  });
}
