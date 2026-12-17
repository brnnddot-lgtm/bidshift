import { handleGetBriefs, handlePostBriefs } from "../../../lib/api-handlers";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleGetBriefs();
}

export async function POST(request: Request) {
  return handlePostBriefs(request);
}
