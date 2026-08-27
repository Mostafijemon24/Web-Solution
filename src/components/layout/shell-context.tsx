"use client";

import { createContext, useContext } from "react";

export type ShellData = {
  user: { name: string; initial: string; role: string; roleKey: string; email: string };
  organization: { id: string; name: string; initial: string; plan: string };
  orgList: { id: string; name: string; initial: string; plan: string; active: boolean }[];
  unreadCount: number;
  attnCount: number;
  isAdmin: boolean;
  theme: string;
  roleView: string;
  canChangePlan?: boolean;
  canCreateWebsite?: boolean;
  canManageReports?: boolean;
  setUnreadCount?: (n: number) => void;
};

export const ShellContext = createContext<ShellData | null>(null);

export function useShell() {
  return useContext(ShellContext);
}
