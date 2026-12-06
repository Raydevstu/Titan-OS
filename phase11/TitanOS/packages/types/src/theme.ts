/** Theme modes supported by the theme engine (002 section 19). */
export type ThemeMode = 'dark' | 'light' | 'system';

/** Resolved theme applied to the document. */
export type ResolvedTheme = 'dark' | 'light';

/** Theme color structure (002 section 19 / 008 section 23). */
export interface ThemeColors {
  readonly primary: string;
  readonly secondary: string;
  readonly accent: string;
  readonly surface: string;
  readonly text: string;
  readonly border: string;
}

/** A registered theme definition (custom + plugin themes arrive in later phases). */
export interface TitanTheme {
  readonly id: string;
  readonly name: string;
  readonly mode: ResolvedTheme;
  readonly colors: ThemeColors;
}
