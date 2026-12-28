import { Children, Fragment, type ReactNode } from 'react';

/**
 * Long ids (`news.news_signal.ingest`, `decisions[3].decision`) may break after . _ / and -, as in print (print/layout.ts), so a
 * column of a table narrows to its longest word and no word is broken in the middle. `<wbr>` adds nothing to copied text.
 */
export function breakable(children: ReactNode): ReactNode {
  return Children.map(children, (child) =>
    typeof child === 'string'
      ? child.split(/(?<=[._/-])(?=[^\s._/-])/).map((part, i) => (
          <Fragment key={i}>
            {i > 0 && <wbr />}
            {part}
          </Fragment>
        ))
      : child,
  );
}
