import { createGetByIdHandler } from '../../handlers';

// Refactored using generic handler
export const GET = createGetByIdHandler(
  (storage, id, project) => storage.getStreamById(id, project),
  'Stream'
);
