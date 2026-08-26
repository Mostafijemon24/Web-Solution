"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client";
import { navStyle } from "@/lib/ui";

type Shell = {
  user: { name: string; initial: string; role: string; roleKey: string; email: string };
  organization: { id: string; name: string; initial: string; plan: string };
  orgList: { id: string; name: string; initial: string; plan: string; active: boolean }[];
  unreadCount: number;
  attnCount: number;
  isAdmin: boolean;
  theme: string;
  roleView: string;
};

const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/attention": "Needs Attention",
  "/notifications": "Notifications",
  "/websites": "Websites",
  "/security": "Security Center",
  "/renewals": "Renewals & Expirations",
  "/centers": "Monitoring Centers",
  "/incidents": "Incident Center",
  "/reports": "Reports",
  "/integrations": "Integrations",
  "/websites/new": "Add Website",
  "/emails": "Email Alerts",
  "/account": "My Account",
  "/team": "Team",
  "/settings": "Settings",
  "/billing": "Billing & Plan",
};

const TOUR_PAGES: Record<string, string> = {
  "/dashboard": "dashboard",
  "/security": "security",
  "/renewals": "renewals",
  "/attention": "attention",
  "/websites": "websites",
  "/centers": "centers",
  "/incidents": "incidents",
  "/integrations": "integrations",
  "/notifications": "notifications",
  "/reports": "reports",
  "/settings": "settings",
  "/websites/new": "connect",
  "/emails": "emails",
  "/account": "account",
  "/team": "team",
  "/billing": "billing",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [shell, setShell] = useState<Shell | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [orgMenu, setOrgMenu] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [theme, setTheme] = useState("light");
  const [roleView, setRoleView] = useState("admin");
  const [tourSeen, setTourSeen] = useState<Record<string, number>>({});
  const [tourPrompt, setTourPrompt] = useState<string | null>(null);
  const [tour, setTour] = useState<{ page: string; step: number } | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ data: Shell }>("/api/v1/bootstrap");
    setShell(r.data);
    setTheme(r.data.theme);
    setRoleView(r.data.roleView);
  }, []);

  useEffect(() => {
    load().catch(() => router.push("/login"));
    api<{ data: Record<string, number> }>("/api/v1/tours")
      .then((r) => setTourSeen(r.data))
      .catch(() => {});
  }, [load, router]);

  useEffect(() => {
    const page = TOUR_PAGES[path];
    if (page && !tourSeen[page]) setTourPrompt(page);
    else setTourPrompt(null);
  }, [path, tourSeen]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
        setNavOpen(false);
        setOrgMenu(false);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const isAdmin = shell?.isAdmin && roleView === "admin";
  const pageTitle = PAGE_TITLES[path] || (path.startsWith("/websites/") ? "Website" : "Web Solution");
  const hasTour = Boolean(TOUR_PAGES[path]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  async function switchOrg(id: string) {
    await api("/api/v1/organizations", { method: "PATCH", body: JSON.stringify({ organizationId: id }) });
    setOrgMenu(false);
    await load();
    router.refresh();
  }

  async function logout() {
    await api("/api/v1/auth/logout", { method: "POST" });
    router.push("/login");
  }

  async function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    await api("/api/v1/profile", { method: "PATCH", body: JSON.stringify({ theme: next }) });
  }

  async function setRole(view: string) {
    setRoleView(view);
    await api("/api/v1/profile", { method: "PATCH", body: JSON.stringify({ roleView: view }) });
    router.push("/dashboard");
  }

  const tourDefs = useMemo(() => TOURS, []);
  const tourCard = tour && tourDefs[tour.page] ? tourDefs[tour.page][tour.step] : null;

  useEffect(() => {
    document.querySelectorAll("[data-tour]").forEach((el) => {
      (el as HTMLElement).style.outline = "";
      (el as HTMLElement).style.outlineOffset = "";
    });
    if (tour && tourCard?.sel) {
      const el = document.querySelector(`[data-tour="${tourCard.sel}"]`) as HTMLElement | null;
      if (el) {
        el.style.outline = "3px solid var(--accent)";
        el.style.outlineOffset = "4px";
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [tour, tourCard]);

  async function markTour(page: string) {
    await api("/api/v1/tours", { method: "POST", body: JSON.stringify({ page }) });
    setTourSeen((s) => ({ ...s, [page]: 1 }));
  }

  if (!shell) {
    return (
      <div id="app" style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--muted)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>
        Loading Web Solution…
      </div>
    );
  }

  const navActive = (href: string) => {
    if (href === "/dashboard") return path === "/dashboard";
    if (href === "/websites") return path === "/websites" || (path.startsWith("/websites/") && path !== "/websites/new");
    return path === href || path.startsWith(`${href}/`);
  };

  const NavBtn = ({ href, icon, label, badge }: { href: string; id?: string; icon: React.ReactNode; label: string; badge?: number }) => (
    <Link href={href} onClick={() => { setNavOpen(false); setTourPrompt(null); setTour(null); }} style={navStyle(navActive(href)) as React.CSSProperties}>
      {icon}
      <span>{label}</span>
      {badge ? <span style={{ marginLeft: "auto", background: "var(--crit)", color: "#fff", fontSize: 11, fontWeight: 800, padding: "1px 8px", borderRadius: 20 }}>{badge}</span> : null}
    </Link>
  );

  const commands = [
    { glyph: "◱", label: "Go to Dashboard", hint: "Overview", href: "/dashboard", c: "info" },
    { glyph: "!", label: "View critical problems", hint: "Needs Attention", href: "/attention", c: "crit" },
    { glyph: "≡", label: "All websites", hint: "Inventory", href: "/websites", c: "info" },
    { glyph: "⛨", label: "Security Center", hint: "Monitoring", href: "/security", c: "crit" },
    { glyph: "🔒", label: "SSL Center", hint: "Monitoring", href: "/centers", c: "ok" },
    { glyph: "△", label: "Incident Center", hint: "Incidents", href: "/incidents", c: "imp" },
    { glyph: "＋", label: "Add a website", hint: "Wizard", href: "/websites/new", c: "ok" },
  ];

  return (
    <div id="app" data-theme={theme} style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--text)", fontSize: 15, lineHeight: 1.5 }}>
      <div id="scrim" data-open={navOpen ? "true" : "false"} onClick={() => setNavOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(8,10,14,.5)", zIndex: 55 }} />

      {toast && (
        <div style={{ position: "fixed", left: "50%", bottom: 28, transform: "translateX(-50%)", zIndex: 95, background: "var(--text)", color: "var(--bg)", padding: "13px 20px", borderRadius: 12, boxShadow: "0 12px 32px rgba(0,0,0,.3)", fontWeight: 700, fontSize: 14, display: "flex", alignItems: "center", gap: 10, animation: "fadeUp .2s ease" }}>
          <span style={{ color: "var(--ok)" }}>✓</span>
          {toast}
        </div>
      )}

      {tourPrompt && !tour && (
        <div style={{ position: "fixed", right: 24, bottom: 24, zIndex: 80, width: 320, maxWidth: "calc(100vw - 32px)", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, boxShadow: "0 20px 50px rgba(0,0,0,.28)", padding: 20, animation: "fadeUp .25s ease" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <span style={{ width: 32, height: 32, borderRadius: 10, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17 }}>🧭</span>
            <div style={{ fontWeight: 800, fontSize: 15 }}>Take a quick tour of this page?</div>
          </div>
          <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--muted)" }}>A 20-second walkthrough of what everything means. You can replay it anytime from the ? in the top bar.</p>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button onClick={() => { setTour({ page: tourPrompt, step: 0 }); setTourPrompt(null); }} style={{ flex: 1, padding: 10, borderRadius: 10, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>Start tour</button>
            <button onClick={() => setTourPrompt(null)} style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", cursor: "pointer" }}>Skip</button>
          </div>
          <button onClick={() => { markTour(tourPrompt); setTourPrompt(null); }} style={{ marginTop: 8, width: "100%", background: "transparent", border: "none", color: "var(--muted)", font: "600 12px inherit", cursor: "pointer" }}>Don&apos;t show again</button>
        </div>
      )}

      {tour && tourCard && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 78, background: "rgba(8,10,14,.35)" }} onClick={() => { markTour(tour.page); setTour(null); }} />
          <div style={{ position: "fixed", left: "50%", bottom: 28, transform: "translateX(-50%)", zIndex: 82, width: 400, maxWidth: "calc(100vw - 32px)", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,.35)", padding: 20, animation: "fadeUp .2s ease" }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "var(--accent)", letterSpacing: ".03em", marginBottom: 4 }}>Step {tour.step + 1} of {tourDefs[tour.page].length}</div>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-.01em", marginBottom: 4 }}>{tourCard.title}</div>
            <p style={{ margin: "0 0 16px", fontSize: 14, color: "var(--muted)" }}>{tourCard.body}</p>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button onClick={() => { markTour(tour.page); setTour(null); }} style={{ background: "transparent", border: "none", color: "var(--muted)", font: "700 13px inherit", cursor: "pointer" }}>Skip tour</button>
              <div style={{ flex: 1 }} />
              <button onClick={() => setTour({ page: tour.page, step: Math.max(0, tour.step - 1) })} style={{ padding: "9px 15px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", cursor: "pointer", visibility: tour.step === 0 ? "hidden" : "visible" }}>Back</button>
              <button
                onClick={() => {
                  if (tour.step >= tourDefs[tour.page].length - 1) {
                    markTour(tour.page);
                    setTour(null);
                  } else setTour({ page: tour.page, step: tour.step + 1 });
                }}
                style={{ padding: "9px 17px", borderRadius: 10, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}
              >
                {tour.step >= tourDefs[tour.page].length - 1 ? "Finish" : "Next"}
              </button>
            </div>
          </div>
        </>
      )}

      {paletteOpen && (
        <div onClick={() => setPaletteOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(8,10,14,.55)", zIndex: 90, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "12vh 20px 20px" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,.35)", overflow: "hidden", animation: "fadeUp .18s ease" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "15px 18px", borderBottom: "1px solid var(--border)" }}>
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--muted)" strokeWidth="1.7"><circle cx="7" cy="7" r="4.5" /><line x1="10.5" y1="10.5" x2="14" y2="14" strokeLinecap="round" /></svg>
              <span style={{ fontSize: 16, color: "var(--muted)" }}>Type a command or jump to a page…</span>
              <span style={{ marginLeft: "auto", fontSize: 11, fontWeight: 700, color: "var(--muted)", background: "var(--surface-2)", padding: "3px 8px", borderRadius: 7 }}>ESC</span>
            </div>
            <div style={{ maxHeight: 340, overflow: "auto", padding: 8 }}>
              {commands.map((c) => (
                <button
                  key={c.href}
                  onClick={() => {
                    setPaletteOpen(false);
                    router.push(c.href);
                  }}
                  style={{ display: "flex", alignItems: "center", gap: 13, width: "100%", padding: "11px 13px", border: "none", background: "transparent", borderRadius: 11, cursor: "pointer", textAlign: "left", color: "var(--text)", font: "inherit" }}
                >
                  <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, background: `var(--${c.c}-soft)`, color: `var(--${c.c})`, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{c.glyph}</span>
                  <span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{c.label}</span>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{c.hint}</span>
                </button>
              ))}
              <button onClick={() => { toggleTheme(); setPaletteOpen(false); }} style={{ display: "flex", alignItems: "center", gap: 13, width: "100%", padding: "11px 13px", border: "none", background: "transparent", borderRadius: 11, cursor: "pointer", textAlign: "left", color: "var(--text)", font: "inherit" }}>
                <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, background: "var(--info-soft)", color: "var(--info)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>◐</span>
                <span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>Toggle dark mode</span>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>Display</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", minHeight: "100vh" }}>
        <aside id="sidebar" data-open={navOpen ? "true" : "false"} style={{ width: 250, flexShrink: 0, background: "var(--surface)", borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", padding: "18px 14px", gap: 3, overflow: "auto" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 11, padding: "6px 8px 14px" }}>
            <div style={{ width: 34, height: 34, borderRadius: 10, background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 800, fontSize: 18 }}>◍</div>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-.02em", lineHeight: 1.15 }}>Web Solution</div>
          </div>

          <div style={{ position: "relative", marginBottom: 8 }}>
            <button onClick={() => setOrgMenu((o) => !o)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 10px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", color: "var(--text)" }}>
              <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, background: "var(--accent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 14 }}>{shell.organization.initial}</span>
              <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                <span style={{ display: "block", fontSize: 13, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{shell.organization.name}</span>
                <span style={{ display: "block", fontSize: 11, color: "var(--muted)" }}>{shell.organization.plan}</span>
              </span>
              <span style={{ color: "var(--muted)", fontSize: 11 }}>▾</span>
            </button>
            {orgMenu && (
              <div style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 6px)", zIndex: 50, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "var(--shadow)", padding: 6 }}>
                <div style={{ fontSize: 10, fontWeight: 800, color: "var(--muted)", letterSpacing: ".06em", padding: "6px 8px 4px" }}>SWITCH WORKSPACE</div>
                {shell.orgList.map((o) => (
                  <button key={o.id} onClick={() => switchOrg(o.id)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: 8, border: "none", borderRadius: 9, cursor: "pointer", background: "transparent", color: "var(--text)" }}>
                    <span style={{ width: 26, height: 26, flexShrink: 0, borderRadius: 7, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 12 }}>{o.initial}</span>
                    <span style={{ flex: 1, minWidth: 0, textAlign: "left", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.name}</span>
                    {o.active && <span style={{ color: "var(--accent)", fontWeight: 800 }}>✓</span>}
                  </button>
                ))}
                <button onClick={() => { setOrgMenu(false); router.push("/billing"); }} style={{ display: "flex", width: "100%", padding: "8px 10px", border: "none", background: "transparent", color: "var(--muted)", font: "700 12px inherit", cursor: "pointer" }}>
                  Billing &amp; plan →
                </button>
              </div>
            )}
          </div>

          {shell.isAdmin && (
            <div style={{ display: "flex", background: "var(--surface-2)", borderRadius: 12, padding: 4, marginBottom: 10 }}>
              <button onClick={() => setRole("admin")} style={{ flex: 1, padding: 7, borderRadius: 9, border: "none", cursor: "pointer", font: "700 13px inherit", background: roleView === "admin" ? "var(--surface)" : "transparent", color: roleView === "admin" ? "var(--text)" : "var(--muted)", boxShadow: roleView === "admin" ? "var(--shadow)" : "none" }}>Admin view</button>
              <button onClick={() => setRole("client")} style={{ flex: 1, padding: 7, borderRadius: 9, border: "none", cursor: "pointer", font: "700 13px inherit", background: roleView !== "admin" ? "var(--surface)" : "transparent", color: roleView !== "admin" ? "var(--text)" : "var(--muted)", boxShadow: roleView !== "admin" ? "var(--shadow)" : "none" }}>Client view</button>
            </div>
          )}

          <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)", letterSpacing: ".07em", padding: "6px 10px 3px" }}>OVERVIEW</div>
          <NavBtn href="/dashboard" id="dashboard" label={isAdmin ? "Dashboard" : "Overview"} icon={<IconDash />} />
          <NavBtn href="/attention" id="attention" label="Needs Attention" badge={shell.attnCount || undefined} icon={<IconWarn />} />
          <NavBtn href="/notifications" id="notifications" label="Notifications" icon={<IconBell />} />

          <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)", letterSpacing: ".07em", padding: "12px 10px 3px" }}>MONITORING</div>
          <NavBtn href="/websites" id="websites" label={isAdmin ? "Websites" : "My Websites"} icon={<IconList />} />
          <NavBtn href="/security" id="security" label="Security Center" icon={<IconShield />} />
          <NavBtn href="/renewals" id="renewals" label="Renewals" icon={<IconCal />} />
          <NavBtn href="/centers" id="centers" label="Monitoring Centers" icon={<IconTarget />} />
          <NavBtn href="/incidents" id="incidents" label="Incidents" icon={<IconInc />} />

          {isAdmin && (
            <>
              <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)", letterSpacing: ".07em", padding: "12px 10px 3px" }}>MANAGE</div>
              <NavBtn href="/reports" id="reports" label="Reports" icon={<IconDoc />} />
              <NavBtn href="/integrations" id="integrations" label="Integrations" icon={<IconLink />} />
              <NavBtn href="/websites/new" id="connect" label="Add Website" icon={<IconPlus />} />
              <NavBtn href="/emails" id="emails" label="Email Alerts" icon={<IconMail />} />
            </>
          )}

          <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)", letterSpacing: ".07em", padding: "12px 10px 3px" }}>ACCOUNT</div>
          <NavBtn href="/account" id="account" label="My Account" icon={<IconUser />} />
          {isAdmin && <NavBtn href="/team" id="team" label="Team" icon={<IconTeam />} />}

          <div style={{ flex: 1, minHeight: 14 }} />
          <NavBtn href="/settings" id="settings" label="Settings" icon={<IconGear />} />
          <button onClick={toggleTheme} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", borderRadius: 12, border: "1px solid var(--border)", background: "transparent", color: "var(--muted)", cursor: "pointer", font: "600 13px inherit" }}>
            <span>{theme === "dark" ? "☀" : "☾"}</span>
            <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 2px", marginTop: 4 }}>
            <button onClick={() => router.push("/account")} style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0, border: "none", background: "transparent", cursor: "pointer", color: "var(--text)", padding: 6, borderRadius: 10 }}>
              <div style={{ width: 34, height: 34, flexShrink: 0, borderRadius: "50%", background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 14 }}>{shell.user.initial}</div>
              <div style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{shell.user.name}</div>
                <div style={{ fontSize: 11, color: "var(--muted)" }}>{shell.user.role}</div>
              </div>
            </button>
            <button onClick={logout} title="Sign out" style={{ border: "none", background: "transparent", color: "var(--muted)", cursor: "pointer", padding: 6, borderRadius: 8 }}>⏻</button>
          </div>
        </aside>

        <div id="content" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <header id="topbar" style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 26px", borderBottom: "1px solid var(--border)", background: "var(--surface)", position: "sticky", top: 0, zIndex: 40 }}>
            <button id="menuBtn" onClick={() => setNavOpen(true)} style={{ alignItems: "center", justifyContent: "center", width: 38, height: 38, borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 18 }}>☰</button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, letterSpacing: "-.01em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{pageTitle}</h2>
            </div>
            <button id="kbtn" onClick={() => setPaletteOpen(true)} style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 12, padding: "9px 12px", color: "var(--muted)", cursor: "pointer", font: "600 13px inherit" }}>
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="7" cy="7" r="4.5" /><line x1="10.5" y1="10.5" x2="14" y2="14" strokeLinecap="round" /></svg>
              Search <span style={{ border: "1px solid var(--border)", borderRadius: 6, padding: "1px 6px", fontSize: 11, fontWeight: 700 }}>⌘K</span>
            </button>
            {hasTour && (
              <button onClick={() => { const p = TOUR_PAGES[path]; if (p) setTour({ page: p, step: 0 }); }} title="Take a tour of this page" style={{ width: 40, height: 40, borderRadius: 11, border: "1px solid var(--border)", background: "transparent", color: "var(--text)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 800 }}>?</button>
            )}
            <button onClick={() => router.push("/notifications")} title="Notifications" style={{ position: "relative", width: 40, height: 40, borderRadius: 11, border: "1px solid var(--border)", background: "transparent", color: "var(--text)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="19" height="19" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M5 8a4 4 0 0 1 8 0c0 3.2 1.1 4 1.1 4H3.9S5 11.2 5 8Z" /><path d="M7.4 15a1.6 1.6 0 0 0 3.2 0" /></svg>
              <span style={{ position: "absolute", top: -4, right: -4, background: "var(--crit)", color: "#fff", fontSize: 10, fontWeight: 800, borderRadius: 20, padding: "1px 5px", border: "2px solid var(--surface)" }}>{shell.unreadCount}</span>
            </button>
          </header>
          <main id="main" style={{ flex: 1, padding: 26, overflow: "auto" }}>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

const TOURS: Record<string, { sel: string; title: string; body: string }[]> = {
  dashboard: [
    { sel: "dash-summary", title: "Your portfolio at a glance", body: "A plain-language summary of how all your websites are doing, generated from live monitoring." },
    { sel: "dash-attention", title: "What needs you first", body: "The most urgent problems across every site, sorted by severity. Red items first." },
    { sel: "dash-renewals", title: "Renewals & expirations", body: "Domains, SSL and hosting that are expiring soon — so nothing lapses by surprise." },
    { sel: "dash-security", title: "Security at a glance", body: "New admins, suspicious logins, file changes and malware signals across your sites." },
    { sel: "dash-score", title: "Portfolio health score", body: "One number combining availability, security, SSL, domains and more. Trend shows week-over-week." },
  ],
  security: [
    { sel: "sec-score", title: "Security score", body: "How secure your portfolio is right now. Critical incidents pull it down sharply." },
    { sel: "sec-tabs", title: "Security areas", body: "Switch between login activity, users, file integrity and malware findings." },
    { sel: "sec-body", title: "Evidence & actions", body: "Each event shows what happened, when, and a recommended action — no fake auto-fixes." },
  ],
  renewals: [
    { sel: "ren-filter", title: "Time window", body: "Focus on what expires in the next 7, 30, 60 or 90 days." },
    { sel: "ren-table", title: "Everything that expires", body: "Domains, SSL and hosting together. The Source badge tells you if a date is verified via API or entered manually." },
  ],
  attention: [{ sel: "attention-top", title: "What needs you first", body: "Every problem across your sites, sorted by urgency — red first, then orange and yellow." }],
  websites: [
    { sel: "websites-top", title: "Your websites", body: "Every site you monitor, each with its health score and key checks at a glance." },
    { sel: "websites-main", title: "Filter & open", body: "Use the filters to focus on healthy, needs-attention or critical sites, then open any card for detail." },
  ],
  centers: [{ sel: "centers-top", title: "Monitoring centers", body: "A focused view per area — SSL, domain, performance, SEO and email — across every site." }],
  incidents: [{ sel: "incidents-top", title: "Incident center", body: "Every problem tracked from detection to resolution, each with a unique incident ID." }],
  integrations: [{ sel: "integrations-top", title: "Integrations", body: "Connect the services that feed monitoring — Google, Cloudflare, SMTP and more. Secrets stay encrypted." }],
  notifications: [{ sel: "notifications-top", title: "Notification center", body: "Everything that happened across your websites, grouped by type." }],
  reports: [{ sel: "reports-top", title: "Reports", body: "Plain-language reports you can hand to clients or your team." }],
  settings: [{ sel: "settings-top", title: "Settings", body: "Control exactly when and how you get notified." }],
  connect: [{ sel: "connect-top", title: "Add a website", body: "An eight-step wizard connects a site securely — no passwords are ever stored." }],
  emails: [{ sel: "emails-top", title: "Email alerts", body: "Simple, human-friendly emails sent automatically — deduplicated so you are never spammed." }],
  account: [{ sel: "account-top", title: "Your account", body: "Your personal profile — photo, name, bio and contact details." }],
  team: [{ sel: "team-top", title: "Your team", body: "Everyone in this workspace, their role and status. Invite members and manage access here." }],
  billing: [{ sel: "billing-top", title: "Billing & plan", body: "Your subscription, usage limits, available plans and past invoices — all in one place." }],
};

function Ico({ d }: { d: React.ReactNode }) {
  return <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7">{d}</svg>;
}
function IconDash() { return <Ico d={<><rect x="2" y="2" width="6" height="6" rx="1.6" /><rect x="10" y="2" width="6" height="6" rx="1.6" /><rect x="2" y="10" width="6" height="6" rx="1.6" /><rect x="10" y="10" width="6" height="6" rx="1.6" /></>} />; }
function IconWarn() { return <Ico d={<><path d="M9 3 16 15 2 15 Z" strokeLinejoin="round" strokeLinecap="round" /><line x1="9" y1="7.5" x2="9" y2="11" /><circle cx="9" cy="13" r="0.4" fill="currentColor" /></>} />; }
function IconBell() { return <Ico d={<><path d="M5 8a4 4 0 0 1 8 0c0 3.2 1.1 4 1.1 4H3.9S5 11.2 5 8Z" strokeLinejoin="round" /><path d="M7.4 15a1.6 1.6 0 0 0 3.2 0" /></>} />; }
function IconList() { return <Ico d={<><line x1="3" y1="5" x2="15" y2="5" strokeLinecap="round" /><line x1="3" y1="9" x2="15" y2="9" strokeLinecap="round" /><line x1="3" y1="13" x2="12" y2="13" strokeLinecap="round" /></>} />; }
function IconShield() { return <Ico d={<path d="M9 2.4 15 4.6v4.2c0 3.9-2.7 6.3-6 6.8-3.3-.5-6-2.9-6-6.8V4.6Z" strokeLinejoin="round" />} />; }
function IconCal() { return <Ico d={<><rect x="2.5" y="3.5" width="13" height="12" rx="1.8" /><line x1="2.5" y1="7" x2="15.5" y2="7" strokeLinecap="round" /><line x1="6" y1="1.8" x2="6" y2="4.5" strokeLinecap="round" /><line x1="12" y1="1.8" x2="12" y2="4.5" strokeLinecap="round" /></>} />; }
function IconTarget() { return <Ico d={<><circle cx="9" cy="9" r="6.2" /><circle cx="9" cy="9" r="2.2" /></>} />; }
function IconInc() { return <Ico d={<><path d="M3 15 9 3 15 15Z" strokeLinejoin="round" strokeLinecap="round" /><line x1="9" y1="8" x2="9" y2="11" strokeLinecap="round" /></>} />; }
function IconDoc() { return <Ico d={<><rect x="3" y="2" width="12" height="14" rx="1.6" /><line x1="6" y1="6" x2="12" y2="6" strokeLinecap="round" /><line x1="6" y1="9" x2="12" y2="9" strokeLinecap="round" /><line x1="6" y1="12" x2="10" y2="12" strokeLinecap="round" /></>} />; }
function IconLink() { return <Ico d={<><circle cx="5" cy="9" r="2.4" /><circle cx="13" cy="9" r="2.4" /><line x1="7.4" y1="9" x2="10.6" y2="9" strokeLinecap="round" /></>} />; }
function IconPlus() { return <Ico d={<><line x1="9" y1="3.5" x2="9" y2="14.5" strokeLinecap="round" strokeWidth="1.9" /><line x1="3.5" y1="9" x2="14.5" y2="9" strokeLinecap="round" strokeWidth="1.9" /></>} />; }
function IconMail() { return <Ico d={<><rect x="2" y="4" width="14" height="10" rx="1.6" /><path d="M2.6 5 9 10 15.4 5" strokeLinejoin="round" /></>} />; }
function IconUser() { return <Ico d={<><circle cx="9" cy="6" r="3" /><path d="M3.5 15.2a5.5 5.5 0 0 1 11 0" strokeLinecap="round" /></>} />; }
function IconTeam() { return <Ico d={<><circle cx="6.5" cy="6.5" r="2.6" /><path d="M2 14.5a4.5 4.5 0 0 1 9 0" strokeLinecap="round" /><path d="M12 4.2a2.6 2.6 0 0 1 0 4.6M13 14.5a4.5 4.5 0 0 0-2.2-3.9" strokeLinecap="round" /></>} />; }
function IconGear() { return <Ico d={<><circle cx="9" cy="9" r="2.6" /><path d="M9 2.2v1.8M9 14v1.8M2.2 9h1.8M14 9h1.8M4.2 4.2l1.3 1.3M12.5 12.5l1.3 1.3M13.8 4.2l-1.3 1.3M5.5 12.5l-1.3 1.3" strokeLinecap="round" /></>} />; }
