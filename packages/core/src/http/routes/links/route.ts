import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { LinkReviewError, reviewLinks } from '../../../validation/linkReview';
import { projectOf } from '../../handlers';

/**
 * GET /api/links/review?kind=feature|business_object&id=<id>&project=<id> (PRODUCTCREATOR-66, mcp.links.review):
 * the link values, the code paths, the questions and the reasons why auto cannot work, for the MCP prompt check_links.
 * 404 for an unknown id, 400 for an unknown kind. Nothing is written.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind') ?? 'feature';
    const id = url.searchParams.get('id');
    if (!id) return Response.json({ error: 'id is required' }, { status: 400 });
    const storage = await getStorage();
    const project = projectOf(storage, url.searchParams.get('project'));
    if (project instanceof Response) return project;
    try {
      return Response.json(reviewLinks(storage.modelSnapshot(), project, kind, id));
    } catch (error) {
      if (error instanceof LinkReviewError) return Response.json({ error: error.message }, { status: error.status });
      throw error;
    }
  } catch (error) {
    logger.error('Failed to review the links', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
