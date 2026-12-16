import { createFileRoute } from "@tanstack/react-router";

export async function handleHealthGet(): Promise<Response> {
  return Response.json({ ok: true }, { status: 200 });
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: handleHealthGet,
    },
  },
});
