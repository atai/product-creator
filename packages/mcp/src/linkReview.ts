import type { LinkReviewData } from '@pc/core/validation/linkReview';

/**
 * The MCP prompt check_links (PRODUCTCREATOR-66, mcp.links.review): the links of a feature or business object, the
 * paths of its code, one question per link kind and the answer form, as one message for a review agent. The review
 * changes nothing in the catalog.
 */
export const CHECK_LINKS_PROMPT = 'check_links';
export const CHECK_LINKS_DESCRIPTION =
  'Review the links of a feature or business object against its code: the message lists every link value, the paths of the code, one question per link kind and the answer form. For an agent that reviews; it changes nothing.';

export const ANSWER_FORM = `## The answer form

One line per link value, in the order of the links above:

\`<link kind> <value>: confirmed | missing | extra | unknown - <file>:<line> that proves it\`

- confirmed: the code shows the link is right.
- missing: the code has it, but the entry does not list it (name the value the entry should list).
- extra: the entry lists it, but the code does not have it.
- unknown: you could not tell; say what you read.

After the lines, a section "Not named by any link": what the code does that no link of the entry names.
Do not change the catalog or the code: you only report.`;

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The message of the prompt, from the data of GET /api/links/review */
export function linkReviewMessage(data: LinkReviewData): string {
  const { kind, mode, reasons, links, codePaths, questions } = data;
  const modeNote =
    mode === 'auto'
      ? kind === 'feature'
        ? 'links_check: auto. The calls are compared with the code by the application: you are not asked about calls. Answer for the other links.'
        : 'links_check: auto. The fields are compared with the Prisma model by the application: you are not asked about fields. Answer for the other links.'
      : reasons.length
        ? `links_check: agent. ${reasons.map(flat).join(' ')}`
        : `links_check: agent. The comparison with the code can work for this entry: auto can be set (it would cover ${kind === 'feature' ? 'the calls' : 'the fields'}). Say so in your answer if the questions below show it is safe.`;

  return `# Review the links of ${kind === 'feature' ? 'the feature' : 'the business object'} ${flat(data.id)} (${flat(data.name)})

You review the links of one catalog entry against its code. You change nothing in the catalog or the code.

${modeNote}

## The links

${links.map((l) => `- ${flat(l)}`).join('\n')}

## The code

${codePaths.length ? codePaths.map((c) => `- ${flat(c)}`).join('\n') : '- (no code path is known for this entry)'}

## The questions

One question per link kind; answer each for every value of the link:

${questions.map((q) => `- ${flat(q)}`).join('\n')}

${ANSWER_FORM}
`;
}
