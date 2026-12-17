import { handleAnalyzePdfPost } from "../../../lib/api-handlers";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleAnalyzePdfPost(request);
}
