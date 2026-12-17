import {
  handleDeleteCompanyLogo,
  handleGetCompanyLogo,
  handleUploadCompanyLogo,
} from "../../../../lib/company-api-handlers";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleGetCompanyLogo();
}

export async function POST(request: Request) {
  return handleUploadCompanyLogo(request);
}

export async function DELETE() {
  return handleDeleteCompanyLogo();
}
