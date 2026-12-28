# Product Creator Design System

Agent-facing package guide for `@pc/design-system`.

## Read order

1. This file — package contract.
2. `tokens.css` — source of truth for palette, radius, elevation.
3. Import `./tailwind` in the app entry CSS (includes tokens + Tailwind `@theme`).
4. Import `./chrome` for window shell and header chrome classes.
5. Import `./typography` (`typography.css`) for reading measure of long catalog prose.

## Import in the desktop app

```css
@import '@pc/design-system/tailwind';
@import '@pc/design-system/chrome';
@import '@pc/design-system/typography';
```

## Do

- Keep token names in `tokens.css` as the only place hex/oklch values change.
- Use semantic Tailwind utilities from the bridge (`bg-bg`, `bg-surface`, `text-fg`, `text-muted`, `border-border`, `bg-accent`, `text-danger`).
- Use chrome classes (`.app-shell`, `.app-header`, `.app-main`, `.app-nav-link`) for the window frame and header.
- Prefer `.pc-prose` from `typography.css` for long catalog and agent prose (reading measure about 72ch, line-height about 1.6).
- Put a Markdown table in a `.pc-md-table` box: a table wider than its card scrolls in the box. Do not use `overflow-wrap: anywhere` in table cells: it lets short columns shrink to single letters.

## Avoid

- Redefining `@theme` colors inside `apps/desktop`.
- Putting raw gray/blue/red palette utilities in new UI.
- Moving React components into this package — behaviour stays in the app.
