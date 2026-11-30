import * as fs from 'fs';
import * as path from 'path';

/**
 * The absolute path of a code link (PRODUCTCREATOR-52). A link is relative to the code base of its component and may
 * leave it with `../`, but never the project root: null for an absolute path (POSIX or Windows, on any OS) or a path
 * that leads outside the root.
 */
export function resolveCodeLink(projectRoot: string, codeBase: string, file: string): string | null {
  const link = file.replace(/\\/g, '/');
  if (link.startsWith('/') || /^[a-z]:/i.test(link)) return null;
  const resolved = path.resolve(projectRoot, codeBase, link);
  const fromRoot = path.relative(projectRoot, resolved);
  return fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot) ? null : resolved;
}

/** Does the link leave the code base (`../`) or is it absolute? Code sync does not analyse such files. */
export function leavesCodeBase(file: string): boolean {
  const link = file.replace(/\\/g, '/');
  if (link.startsWith('/') || /^[a-z]:/i.test(link)) return true;
  const normal = path.posix.normalize(link);
  return normal === '..' || normal.startsWith('../');
}

/** The check code sync uses for a link that leaves the code base: the file exists and lies inside the project root. */
export const linkExistsInRoot = (projectRoot: string | null, codeBase: string) => (file: string): boolean => {
  const resolved = projectRoot ? resolveCodeLink(projectRoot, codeBase, file) : null;
  return Boolean(resolved && fs.existsSync(resolved));
};
