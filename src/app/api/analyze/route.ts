import { handleAnalyzePost } from "../../../lib/api-handlers";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleAnalyzePost(request);
}
