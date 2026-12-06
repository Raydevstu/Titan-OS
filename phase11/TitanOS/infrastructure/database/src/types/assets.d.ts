/** Vite-style raw asset imports (bundled SQL migration sources). */
declare module '*?raw' {
  const content: string;
  export default content;
}
