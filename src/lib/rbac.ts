import { Role } from "@prisma/client";
import { TenantContext } from "./auth";

export const PERMISSIONS = {
  org: {
    manage: ["OWNER", "ADMIN"],
    billing: ["OWNER", "ADMIN"],
    delete: ["OWNER"],
  },
  team: {
    invite: ["OWNER", "ADMIN"],
    manage: ["OWNER", "ADMIN"],
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT"],
  },
  websites: {
    create: ["OWNER", "ADMIN"],
    edit: ["OWNER", "ADMIN", "DEVELOPER"],
    delete: ["OWNER", "ADMIN"],
    pause: ["OWNER", "ADMIN", "DEVELOPER"],
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT", "VIEWER"],
  },
  incidents: {
    ack: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT"],
    resolve: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER"],
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT", "VIEWER"],
  },
  security: {
    review: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER"],
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT"],
  },
  integrations: {
    manage: ["OWNER", "ADMIN"],
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER"],
  },
  reports: {
    generate: ["OWNER", "ADMIN", "DEVELOPER", "SUPPORT"],
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT", "VIEWER"],
  },
  settings: {
    manage: ["OWNER", "ADMIN"],
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT"],
  },
  technical: {
    view: ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_MANAGER"],
  },
} as const;

export type PermissionGroup = keyof typeof PERMISSIONS;
export type PermissionAction<G extends PermissionGroup> = keyof (typeof PERMISSIONS)[G];

export function hasRole(role: Role, allowed: readonly string[]) {
  return allowed.includes(role);
}

export function can<G extends PermissionGroup>(tenant: TenantContext, group: G, action: PermissionAction<G>) {
  const allowed = PERMISSIONS[group][action] as readonly string[];
  return hasRole(tenant.membership.role, allowed);
}

export function assertCan<G extends PermissionGroup>(tenant: TenantContext, group: G, action: PermissionAction<G>) {
  if (!can(tenant, group, action)) {
    const err = new Error("FORBIDDEN");
    err.name = "FORBIDDEN";
    throw err;
  }
}

export function isAdminLike(role: Role) {
  return role !== Role.VIEWER;
}

export function roleLabel(role: Role) {
  switch (role) {
    case Role.OWNER:
      return "Owner";
    case Role.ADMIN:
      return "Admin";
    case Role.DEVELOPER:
      return "Developer";
    case Role.SECURITY_MANAGER:
      return "Security Manager";
    case Role.SUPPORT:
      return "Support";
    case Role.VIEWER:
      return "Viewer";
  }
}

export function roleAccessCopy(role: Role) {
  switch (role) {
    case Role.OWNER:
      return "Full access to every website, setting, integration and user.";
    case Role.ADMIN:
      return "Manages websites, alerts and reports across all clients.";
    case Role.DEVELOPER:
      return "Sees technical details, logs and file-integrity evidence.";
    case Role.SECURITY_MANAGER:
      return "Reviews security events, file integrity and malware signals.";
    case Role.SUPPORT:
      return "Views incidents and acknowledges problems; no billing or secrets.";
    case Role.VIEWER:
      return "Sees only their own websites and simple health reports.";
  }
}
