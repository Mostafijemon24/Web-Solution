import { describe, expect, it } from "vitest";
import { dismissWhere, listWhere, markReadWhere, notificationScope } from "./actions";

describe("notification tenant scope", () => {
  it("always includes organization and user", () => {
    expect(notificationScope("org-a", "user-1")).toEqual({ organizationId: "org-a", userId: "user-1" });
    expect(markReadWhere("org-a", "user-1").organizationId).toBe("org-a");
    expect(markReadWhere("org-b", "user-1").organizationId).toBe("org-b");
    expect(markReadWhere("org-a", "user-1")).not.toEqual(markReadWhere("org-b", "user-1"));
  });

  it("mark-all read never drops organizationId", () => {
    const where = markReadWhere("org-a", "user-1");
    expect(where).toMatchObject({ organizationId: "org-a", userId: "user-1", read: false, dismissedAt: null });
    expect("id" in where).toBe(false);
  });

  it("mark one read is limited to supplied ids plus tenant", () => {
    expect(markReadWhere("org-a", "user-1", ["n1"])).toMatchObject({
      organizationId: "org-a",
      userId: "user-1",
      id: { in: ["n1"] },
    });
  });

  it("dismiss archives instead of deleting", () => {
    const where = dismissWhere("org-a", "user-1");
    expect(where.dismissedAt).toBeNull();
    expect(where.organizationId).toBe("org-a");
  });

  it("list filters preserve tenant and hide archived", () => {
    expect(listWhere("org-a", "user-1", "All")).toMatchObject({ organizationId: "org-a", dismissedAt: null });
    expect(listWhere("org-a", "user-1", "Unread")).toMatchObject({ read: false, dismissedAt: null });
    expect(listWhere("org-a", "user-1", "Critical")).toMatchObject({ category: "Critical" });
  });
});
