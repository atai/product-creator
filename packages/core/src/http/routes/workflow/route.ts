import { createGetByIdHandler } from '../../handlers';

// Refactored using generic handler
export const GET = createGetByIdHandler(
  (storage, id, project) => storage.getWorkflowById(id, project),
  'Workflow'
);
