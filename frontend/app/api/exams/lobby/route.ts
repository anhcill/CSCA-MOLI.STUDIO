import { readExamList } from '@/lib/api/examProxy';

export const preferredRegion = 'sin1';
export const runtime = 'nodejs';

export function GET(request: Request) {
  return readExamList(request);
}
