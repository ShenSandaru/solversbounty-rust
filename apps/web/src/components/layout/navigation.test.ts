import { describe, expect, it } from "vitest";
import { isNavActive, navItemsForMode, pageContext } from "./navigation";

describe("navItemsForMode", () => {
  it("shows marketplace and get started when mode is unset", () => {
    expect(navItemsForMode(null).map((item) => item.label)).toEqual(["Marketplace", "Get started"]);
  });

  it("focuses solver tools in solver mode", () => {
    expect(navItemsForMode("solver").map((item) => item.label)).toEqual([
      "Marketplace",
      "My activity",
    ]);
  });

  it("focuses creator tools in creator mode", () => {
    expect(navItemsForMode("creator").map((item) => item.label)).toEqual([
      "My bounties",
      "Create bounty",
      "Research",
    ]);
  });

  it("shows only Admin navigation for allowlisted admin sessions", () => {
    const expected = ["Overview", "Creators", "Solver reviews", "Moderation", "Payouts"];
    expect(navItemsForMode(null, { isAdmin: true }).map((item) => item.label)).toEqual(expected);
    expect(navItemsForMode("solver", { isAdmin: true }).map((item) => item.label)).toEqual(expected);
    expect(navItemsForMode("creator", { isAdmin: true }).map((item) => item.label)).toEqual(expected);
    expect(navItemsForMode("solver").map((item) => item.label)).not.toContain("Moderation");
  });
});

describe("isNavActive", () => {
  it("treats challenge detail routes as marketplace", () => {
    expect(isNavActive("/bounties/abc", "/bounties")).toBe(true);
    expect(isNavActive("/bounties/create", "/bounties")).toBe(false);
    expect(isNavActive("/bounties/create", "/bounties/create")).toBe(true);
  });
});

describe("pageContext", () => {
  it("labels dashboard by mode", () => {
    expect(pageContext("/dashboard", "solver").section).toBe("My activity");
    expect(pageContext("/dashboard", "creator").section).toBe("My bounties");
    expect(pageContext("/research", null).detail).toContain("Owner aggregates");
    expect(pageContext("/admin", null).section).toBe("Admin");
  });
});
