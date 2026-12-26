/** Word-level diff of two texts (catalog.change.review R12). */

export type WordDiffKind = 'equal' | 'insert' | 'delete';

export interface WordDiffOp {
  kind: WordDiffKind;
  text: string;
}

function wordsOf(text: string): string[] {
  return text.length ? text.split(/(\s+)/).filter((w) => w.length) : [];
}

/** Longest common subsequence of words; inserts, deletes and replacements (delete+insert) */
export function diffWords(before: string, after: string): WordDiffOp[] {
  const a = wordsOf(before);
  const b = wordsOf(after);
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: WordDiffOp[] = [];
  const push = (kind: WordDiffKind, text: string) => {
    const last = ops[ops.length - 1];
    if (last && last.kind === kind) last.text += text;
    else ops.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push('equal', a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push('delete', a[i]);
      i++;
    } else {
      push('insert', b[j]);
      j++;
    }
  }
  while (i < n) {
    push('delete', a[i]);
    i++;
  }
  while (j < m) {
    push('insert', b[j]);
    j++;
  }
  return ops;
}
