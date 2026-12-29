import { getStorage } from '../../../storage';

export async function GET(request: Request) {
  try {
    const storage = await getStorage();
    const appId = new URL(request.url).searchParams.get('app');

    return Response.json(storage.entriesOfWithMeta('workflow', appId));
  } catch (error) {
    console.error('Failed to fetch workflows', error);
    return Response.json({ error: 'Failed to fetch workflows' }, { status: 500 });
  }
}
