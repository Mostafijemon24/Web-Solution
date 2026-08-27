export function portfolioSummary(c: { total: number; healthy: number; attention: number; critical: number; notmon: number }) {
  if (c.total === 0) {
    return "No websites added yet. Add a website to start external monitoring. WordPress login, users and file integrity need the agent plugin.";
  }
  if (c.critical > 0) {
    return `${c.critical} website${c.critical === 1 ? "" : "s"} require${c.critical === 1 ? "s" : ""} immediate attention.`;
  }
  if (c.attention > 0) {
    return `${c.attention} website${c.attention === 1 ? "" : "s"} require${c.attention === 1 ? "s" : ""} attention.`;
  }
  if (c.notmon === c.total) {
    return "No websites are currently being monitored.";
  }
  if (c.healthy > 0) {
    return "Your portfolio is healthy.";
  }
  return "No websites are currently being monitored.";
}

export function isViewerRestrictedPath(path: string) {
  if (path === "/security" || path.startsWith("/security/")) return true;
  if (path === "/team" || path.startsWith("/team/")) return true;
  if (path === "/integrations" || path.startsWith("/integrations/")) return true;
  if (path === "/websites/new") return true;
  return false;
}
