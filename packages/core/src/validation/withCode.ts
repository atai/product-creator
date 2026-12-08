import { codeLinkIssues } from './codeLinks';
import { designReporter } from './design';
import { validateModel, type CatalogModel, type ValidationIssue } from './model';

/**
 * The problems of the catalog with the comparison of the entries in links_check: auto with the code
 * (PRODUCTCREATOR-66, validation.code_links.compare). It parses code, so only the places that show the problems
 * of the catalog use it (GET /api/validation, validate_catalog, `product-creator lint`); saves, plans and specs
 * use validateModel.
 */
export function validateWithCode(model: CatalogModel): ValidationIssue[] {
  const issues = validateModel(model);
  if (model.context) codeLinkIssues(model, model.context, designReporter(model.context, issues));
  return issues;
}
