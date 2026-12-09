/** Fonts shipped with the app, inlined into the print page as data URLs (resources/fonts) */
declare module '*.woff2?inline' {
  const src: string;
  export default src;
}

/** The print styles, as text: the print window and the HTML file carry them in a style element */
declare module '*.css?inline' {
  const css: string;
  export default css;
}
