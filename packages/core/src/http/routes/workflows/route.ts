import { getStorage } from '../../../storage';

export async function GET(request: Request) {
  try {
    const storage = await getStorage();
    const appId = new URL(request.url).searchParams.get('app');

    const workflows = storage.entriesOf('workflow', appId);

    return Response.json(workflows);
  } catch (error) {
    console.error('Failed to fetch workflows', error);
    return Response.json({ error: 'Failed to fetch workflows' }, { status: 500 });
  }
}
