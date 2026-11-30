import { getStorage } from '../../../storage';
import logger from '../../../logger';

export async function GET(request: Request) {
  try {
    const storage = await getStorage();
    const searchParams = new URL(request.url).searchParams;
    const appId = searchParams.get('app');

    return Response.json(storage.entriesOf('feature', appId));
  } catch (error) {
    logger.error('Failed to fetch index', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
