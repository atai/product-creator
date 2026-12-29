import { getStorage } from '../../../storage';

export async function GET(request: Request) {
  try {
    const storage = await getStorage();
    const appId = new URL(request.url).searchParams.get('app');

    return Response.json(storage.entriesOfWithMeta('stream', appId));
  } catch (error) {
    console.error('Failed to fetch streams', error);
    return Response.json({ error: 'Failed to fetch streams' }, { status: 500 });
  }
}
