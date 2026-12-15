import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { buildSmsStartHref } from "@/lib/sms";
import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("serves /log from the public app layout with no authenticated parent", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/log");

    expect(matches.map((match) => match.routeId)).toEqual([rootRouteId, "/_app", "/_app/log"]);
  });
});

describe("Text START link", () => {
  it("pre-fills START using the ?& form that works on iPhone and Android", () => {
    expect(buildSmsStartHref("+1 (555) 010-0199")).toBe("sms:+15550100199?&body=START");
  });

  it("gives no link when no number is configured", () => {
    expect(buildSmsStartHref(null)).toBeNull();
    expect(buildSmsStartHref("  ")).toBeNull();
  });
});
