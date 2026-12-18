import { createFileRoute } from "@tanstack/react-router";
import { getAiDiagnostics } from "@/lib/ai-intent";

export async function handleHealthGet(): Promise<Response> {
  return Response.json({ ok: true, ai: getAiDiagnostics() }, { status: 200 });
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: handleHealthGet,
    },
  },
});
