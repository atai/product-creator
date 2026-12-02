/**
 * The one place where text is marked for the two renderers (PRODUCTCREATOR-19, spec.document.compose R2 and R12).
 *
 * - A pipe that a Markdown table or list needs escaped has a mark in front of it instead of a backslash. The Markdown renderer
 *   turns the mark into the backslash, so the spec is written as it always was. A print document takes the marks away: its text has
 *   the pipe as the author wrote it, and a backslash the author wrote stays a backslash, because only the mark is ever removed.
 * - A character of a name that Markdown would read as a link, emphasis, code or strike-through (`[ ] ( ) * ` ~`) has a "literal"
 *   mark in front of it. The Markdown renderer drops the mark (the Markdown stays byte-identical); the print layout reads the
 *   marked character as plain text, so a name such as `Link code [EN]` inside a link is shown as a link with that name.
 *
 * The marks are Unicode noncharacters (U+FDD0 to U+FDD2): they are reserved for internal use and are not text. If an author wrote
 * one of them anyway, `markPipes` writes it as the escape and a digit, and both renderers give it back unchanged, so the text of
 * the author is never changed. (Private use characters, such as U+E000, are ordinary text and need nothing.)
 */
export const PIPE_MARK = String.fromCharCode(0xfdd0);
const ESCAPE = String.fromCharCode(0xfdd1);
/** In front of a character that is plain text in a name, in the blocks of a print document */
export const LITERAL_MARK = String.fromCharCode(0xfdd2);
const SPECIAL = new RegExp(`[${PIPE_MARK}${ESCAPE}${LITERAL_MARK}]`, 'g');
const RESOLVE = new RegExp(`${PIPE_MARK}|${LITERAL_MARK}|${ESCAPE}([012])`, 'g');
const ESCAPED = [PIPE_MARK, ESCAPE, LITERAL_MARK];

/** Marks every pipe of a text: `a|b` becomes `a<mark>|b` */
export const markPipes = (text: string): string => text.replace(SPECIAL, (c) => `${ESCAPE}${ESCAPED.indexOf(c)}`).replace(/\|/g, `${PIPE_MARK}|`);

/** Marks the characters of a name that Markdown reads as something else; call it on a text that went through `markPipes` */
export const literal = (text: string): string => text.replace(/[[\]()*`~]/g, `${LITERAL_MARK}$&`);

/** Turns the marks into `pipe` and `literalMark` and every escaped character of the author back */
const resolve = (text: string, pipe: string, literalMark: string, written = LITERAL_MARK): string =>
  text.replace(RESOLVE, (found, digit: string | undefined) => (found === PIPE_MARK ? pipe : found === LITERAL_MARK ? literalMark : digit === '2' ? written : ESCAPED[Number(digit)]));

/** The Markdown of a text: every pipe mark is the backslash of an escaped pipe, the literal marks are gone */
export const markdownOf = (text: string): string => resolve(text, '\\', '');

/**
 * The text as people write it: the pipe marks are gone; the literal marks stay for the layout, which reads the marked character as text.
 * A literal mark that the author wrote comes as two marks in a row (a mark marks itself), so that the layout can tell it from its own marks
 */
export const plainOf = (text: string): string => resolve(text, '', LITERAL_MARK, LITERAL_MARK + LITERAL_MARK);

/** The text without any mark (for a place that shows it as it is) */
export const unmarked = (text: string): string => resolve(text, '', '');

/** A copy of a value with the pipe marks taken out of every string in it */
export function withoutMarks<T>(value: T): T {
  if (typeof value === 'string') return plainOf(value) as T;
  if (Array.isArray(value)) return value.map((x) => withoutMarks(x)) as T;
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutMarks(v)])) as T;
  return value;
}
