import { getStorage } from '../../../storage';
import type { BusinessObject } from '../../../types';
import {
  getRootObjects,
  groupObjectsByParent,
} from '../../../businessObjects/hierarchy';

export interface BusinessObjectWithChildren extends BusinessObject {
  childObjects?: BusinessObjectWithChildren[];
  project?: string;
  component?: string;
}

export async function GET(request: Request) {
  try {
    const storage = await getStorage();
    const appId = new URL(request.url).searchParams.get('app');
    const hierarchical = new URL(request.url).searchParams.get('hierarchical') === 'true';

    const businessObjects = storage.entriesOfWithMeta('business_object', appId);

    // If hierarchical mode is requested, group objects by parent
    if (hierarchical) {
      const rootObjects = getRootObjects(businessObjects);
      const grouped = groupObjectsByParent(businessObjects);

      const result: BusinessObjectWithChildren[] = rootObjects.map((obj) => {
        const children = grouped.get(obj.id) || [];
        return {
          ...obj,
          childObjects: children.length > 0 ? children : undefined,
        };
      });

      return Response.json(result);
    }

    return Response.json(businessObjects);
  } catch (error) {
    console.error('Failed to fetch business objects', error);
    return Response.json({ error: 'Failed to fetch business objects' }, { status: 500 });
  }
}




