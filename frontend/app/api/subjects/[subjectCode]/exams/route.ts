import { readExamList } from '@/lib/api/examProxy';

export const preferredRegion = 'sin1';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ subjectCode: string }> }) {
  const { subjectCode } = await context.params;
  return readExamList(request, subjectCode);
}
