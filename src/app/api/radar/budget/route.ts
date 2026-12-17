import {
  handleGetBudgetPolicy,
  handlePutBudgetPolicy,
} from "../../../../lib/intelligence/intelligence-api-handlers";

export async function GET(request: Request) {
  return handleGetBudgetPolicy(request);
}

export async function PUT(request: Request) {
  return handlePutBudgetPolicy(request);
}
