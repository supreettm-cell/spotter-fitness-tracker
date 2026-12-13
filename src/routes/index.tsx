import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/log", replace: true });
  },
  head: () => ({
    meta: [
      { title: "Spotter — Text your sets, hit your protein" },
      { name: "description", content: "Log your lifts and protein in seconds. Built for college students." },
      { property: "og:title", content: "Spotter — Text your sets, hit your protein" },
      { property: "og:description", content: "Log your lifts and protein in seconds. Built for college students." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});
