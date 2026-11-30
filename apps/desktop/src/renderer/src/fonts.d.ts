/** Fonts shipped with the app, inlined into the print page as data URLs (resources/fonts) */
declare module '*.woff2?inline' {
  const src: string;
  export default src;
}
