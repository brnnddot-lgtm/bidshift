import { handleGetCompany, handlePatchCompany } from "../../../lib/company-api-handlers";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleGetCompany();
}

export async function PATCH(request: Request) {
  return handlePatchCompany(request);
}
