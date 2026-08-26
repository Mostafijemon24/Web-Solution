"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PasswordField } from "@/components/ui/PasswordField";
import { api } from "@/lib/client";
import { inputStyle, labelStyle, primaryBtn } from "@/lib/ui";
import { StrengthBar } from "@/components/ui/StrengthBar";

type Mode = "signin" | "register" | "forgot" | "sent" | "reset" | "verify";

export function AuthScreen({ initialMode }: { initialMode: Mode }) {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [npass, setNpass] = useState("");
  const [npass2, setNpass2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [remember, setRemember] = useState(false);
  const [totp, setTotp] = useState("");
  const [needs2fa, setNeeds2fa] = useState(false);
  const token = params.get("token") || "";

  async function run(fn: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="app" data-theme="light" style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--text)", fontSize: 15, lineHeight: 1.5 }}>
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: "radial-gradient(1200px 600px at 70% -10%,var(--accent-soft),transparent),var(--bg)" }}>
        <div style={{ width: "100%", maxWidth: 420, animation: "fadeUp .5s ease" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, justifyContent: "center", marginBottom: 22 }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 800, fontSize: 20 }}>◍</div>
            <div style={{ fontSize: 21, fontWeight: 800, letterSpacing: "-.02em" }}>Web Solution</div>
          </div>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 30 }}>
            {error && (
              <div role="alert" style={{ background: "var(--crit-soft)", color: "var(--crit)", borderRadius: 10, padding: "11px 14px", fontSize: 13, fontWeight: 700, marginBottom: 16 }}>
                {error}
              </div>
            )}

            {mode === "signin" && (
              <>
                {resetDone && (
                  <div style={{ background: "var(--ok-soft)", color: "var(--ok)", borderRadius: 10, padding: "11px 14px", fontSize: 13, fontWeight: 700, marginBottom: 16 }}>✓ Password changed. Please sign in.</div>
                )}
                <h1 style={{ margin: "0 0 4px", fontSize: 23, fontWeight: 800, letterSpacing: "-.02em" }}>Welcome back</h1>
                <p style={{ margin: "0 0 22px", color: "var(--muted)", fontSize: 15 }}>Sign in to monitor, protect &amp; manage all your websites.</p>
                {needs2fa ? (
                  <>
                    <label style={labelStyle}>Authenticator code</label>
                    <input value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="123456" style={{ ...inputStyle, marginBottom: 16 }} />
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password: pass, totp }) });
                          router.push("/dashboard");
                          router.refresh();
                        })
                      }
                      style={primaryBtn}
                    >
                      Verify &amp; sign in
                    </button>
                  </>
                ) : (
                  <>
                    <label style={labelStyle}>Email</label>
                    <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" style={{ ...inputStyle, marginBottom: 16 }} />
                    <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
                      <label style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)" }}>Password</label>
                      <button onClick={() => setMode("forgot")} style={{ marginLeft: "auto", background: "transparent", border: "none", color: "var(--accent)", font: "700 13px inherit", cursor: "pointer" }}>
                        Forgot password?
                      </button>
                    </div>
                    <div style={{ marginBottom: 16 }}>
                      <PasswordField value={pass} onChange={setPass} placeholder="Enter your password" autoComplete="current-password" />
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)", marginBottom: 20, cursor: "pointer" }}>
                      <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--accent)" }} /> Remember me on this device
                    </label>
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const r = await api<{ needs2fa?: boolean }>("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password: pass, remember, totp: totp || undefined }) });
                          if (r.needs2fa) setNeeds2fa(true);
                          else {
                            router.push("/dashboard");
                            router.refresh();
                          }
                        })
                      }
                      style={primaryBtn}
                    >
                      {busy ? "Signing in…" : "Sign in"}
                    </button>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "18px 0", color: "var(--muted)", fontSize: 12 }}>
                      <span style={{ flex: 1, height: 1, background: "var(--border)" }} />or<span style={{ flex: 1, height: 1, background: "var(--border)" }} />
                    </div>
                    <a href="/api/v1/auth/google" style={{ ...primaryBtn, background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", padding: 12, fontSize: 14, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, boxSizing: "border-box" }}>
                      <span style={{ fontWeight: 800, color: "var(--accent)" }}>G</span> Continue with Google
                    </a>
                    <div style={{ textAlign: "center", marginTop: 18, fontSize: 14, color: "var(--muted)" }}>
                      New to Web Solution?{" "}
                      <Link href="/register" style={{ background: "transparent", border: "none", color: "var(--accent)", font: "700 14px inherit", cursor: "pointer" }}>
                        Create an account
                      </Link>
                    </div>
                  </>
                )}
              </>
            )}

            {mode === "register" && (
              <>
                <h1 style={{ margin: "0 0 4px", fontSize: 23, fontWeight: 800, letterSpacing: "-.02em" }}>Create your account</h1>
                <p style={{ margin: "0 0 20px", color: "var(--muted)", fontSize: 15 }}>Start monitoring your websites in minutes.</p>
                <label style={labelStyle}>Full name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Mostafij Emon" style={{ ...inputStyle, marginBottom: 14 }} />
                <label style={labelStyle}>Email</label>
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" style={{ ...inputStyle, marginBottom: 14 }} />
                <label style={labelStyle}>Password</label>
                <div style={{ marginBottom: 8 }}>
                  <PasswordField value={pass} onChange={setPass} placeholder="Create a password" autoComplete="new-password" />
                </div>
                <StrengthBar password={pass} />
                <label style={labelStyle}>Confirm password</label>
                <div style={{ marginBottom: 20 }}>
                  <PasswordField value={pass2} onChange={setPass2} placeholder="Re-enter your password" autoComplete="new-password" />
                </div>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      if (pass !== pass2) throw new Error("Passwords do not match.");
                      await api("/api/v1/auth/register", { method: "POST", body: JSON.stringify({ name, email, password: pass }) });
                      setMode("verify");
                    })
                  }
                  style={primaryBtn}
                >
                  {busy ? "Creating…" : "Create account"}
                </button>
                <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "18px 0", color: "var(--muted)", fontSize: 12 }}>
                  <span style={{ flex: 1, height: 1, background: "var(--border)" }} />or<span style={{ flex: 1, height: 1, background: "var(--border)" }} />
                </div>
                <a href="/api/v1/auth/google" style={{ ...primaryBtn, background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", padding: 12, fontSize: 14, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, boxSizing: "border-box" }}>
                  <span style={{ fontWeight: 800, color: "var(--accent)" }}>G</span> Continue with Google
                </a>
                <div style={{ textAlign: "center", marginTop: 18, fontSize: 14, color: "var(--muted)" }}>
                  Already have an account?{" "}
                  <Link href="/login" style={{ color: "var(--accent)", font: "700 14px inherit" }}>
                    Sign in
                  </Link>
                </div>
              </>
            )}

            {mode === "forgot" && (
              <>
                <h1 style={{ margin: "0 0 4px", fontSize: 23, fontWeight: 800, letterSpacing: "-.02em" }}>Reset your password</h1>
                <p style={{ margin: "0 0 20px", color: "var(--muted)", fontSize: 15 }}>Enter your email and we&apos;ll send you a secure reset link.</p>
                <label style={labelStyle}>Email</label>
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" style={{ ...inputStyle, marginBottom: 20 }} />
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api("/api/v1/auth/forgot", { method: "POST", body: JSON.stringify({ email }) });
                      setMode("sent");
                    })
                  }
                  style={primaryBtn}
                >
                  Send reset link
                </button>
                <div style={{ textAlign: "center", marginTop: 18, fontSize: 14 }}>
                  <button onClick={() => setMode("signin")} style={{ background: "transparent", border: "none", color: "var(--accent)", font: "700 14px inherit", cursor: "pointer" }}>
                    ← Back to sign in
                  </button>
                </div>
              </>
            )}

            {mode === "sent" && (
              <div style={{ textAlign: "center" }}>
                <div style={{ width: 64, height: 64, margin: "6px auto 14px", borderRadius: "50%", background: "var(--info-soft)", color: "var(--info)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28 }}>✉</div>
                <h1 style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}>Check your email</h1>
                <p style={{ margin: "0 0 20px", color: "var(--muted)", fontSize: 15 }}>
                  We&apos;ve sent a secure reset link to <span style={{ fontWeight: 700, color: "var(--text)" }}>{email}</span>. The link expires in 30 minutes.
                </p>
                <p style={{ fontSize: 13, color: "var(--muted)" }}>Open the link from your inbox to continue. In development, the link is also printed in the server log.</p>
                <div style={{ marginTop: 12, fontSize: 13, color: "var(--muted)" }}>
                  Didn&apos;t get it?{" "}
                  <button
                    onClick={() => run(async () => api("/api/v1/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }))}
                    style={{ background: "transparent", border: "none", color: "var(--accent)", font: "700 13px inherit", cursor: "pointer" }}
                  >
                    Resend email
                  </button>
                </div>
              </div>
            )}

            {mode === "reset" && (
              <>
                <h1 style={{ margin: "0 0 4px", fontSize: 23, fontWeight: 800, letterSpacing: "-.02em" }}>Create a new password</h1>
                <p style={{ margin: "0 0 20px", color: "var(--muted)", fontSize: 15 }}>Choose a strong password you haven&apos;t used before.</p>
                <label style={labelStyle}>New password</label>
                <div style={{ marginBottom: 8 }}>
                  <PasswordField value={npass} onChange={setNpass} placeholder="New password" autoComplete="new-password" />
                </div>
                <StrengthBar password={npass} />
                <label style={labelStyle}>Confirm new password</label>
                <div style={{ marginBottom: 20 }}>
                  <PasswordField value={npass2} onChange={setNpass2} placeholder="Re-enter new password" />
                </div>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      if (npass !== npass2) throw new Error("Passwords do not match.");
                      await api("/api/v1/auth/reset", { method: "POST", body: JSON.stringify({ token, password: npass }) });
                      setResetDone(true);
                      setMode("signin");
                    })
                  }
                  style={primaryBtn}
                >
                  Update password
                </button>
              </>
            )}

            {mode === "verify" && (
              <div style={{ textAlign: "center" }}>
                <div style={{ width: 64, height: 64, margin: "6px auto 14px", borderRadius: "50%", background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28 }}>✉</div>
                <h1 style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}>Verify your email</h1>
                <p style={{ margin: "0 0 20px", color: "var(--muted)", fontSize: 15 }}>
                  We&apos;ve sent a verification link to <span style={{ fontWeight: 700, color: "var(--text)" }}>{email}</span>. Confirm it to activate your account.
                </p>
                {token ? (
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api("/api/v1/auth/verify", { method: "POST", body: JSON.stringify({ token }) });
                        router.push("/dashboard");
                      })
                    }
                    style={primaryBtn}
                  >
                    I&apos;ve verified — continue
                  </button>
                ) : (
                  <p style={{ fontSize: 13, color: "var(--muted)" }}>Open the link in your email. In development, the URL is printed in the server log.</p>
                )}
                <div style={{ marginTop: 12, fontSize: 13, color: "var(--muted)" }}>
                  <button
                    onClick={() => run(async () => api("/api/v1/auth/resend-verification", { method: "POST", body: JSON.stringify({ email }) }))}
                    style={{ background: "transparent", border: "none", color: "var(--accent)", font: "700 13px inherit", cursor: "pointer" }}
                  >
                    Resend email
                  </button>{" "}
                  ·{" "}
                  <Link href="/register" style={{ color: "var(--accent)", font: "700 13px inherit" }}>
                    Change email
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
