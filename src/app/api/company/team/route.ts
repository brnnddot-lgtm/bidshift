import { handlePostPersonnel } from "../../../../lib/company-api-handlers";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handlePostPersonnel(request);
}
