export type NotificationAction = "read" | "dismiss";

export function notificationScope(organizationId: string, userId: string) {
  return { organizationId, userId };
}

export function markReadWhere(organizationId: string, userId: string, ids?: string[]) {
  return {
    ...notificationScope(organizationId, userId),
    read: false,
    dismissedAt: null,
    ...(ids?.length ? { id: { in: ids } } : {}),
  };
}

export function dismissWhere(organizationId: string, userId: string, ids?: string[]) {
  return {
    ...notificationScope(organizationId, userId),
    dismissedAt: null,
    ...(ids?.length ? { id: { in: ids } } : {}),
  };
}

export function listWhere(
  organizationId: string,
  userId: string,
  filter: string,
) {
  const scope = { ...notificationScope(organizationId, userId), dismissedAt: null };
  return {
    ...scope,
    ...(filter === "Unread" ? { read: false } : {}),
    ...(filter === "Critical" || filter === "Warning" || filter === "Resolved" ? { category: filter } : {}),
  };
}
