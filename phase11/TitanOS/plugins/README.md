# plugins

First-party and third-party plugins. Every app, widget and agent is a
plugin per 003-Plugin-SDK-Spec — loaded through the Phase 4 framework
(`@titan/core-plugin-manager`): manifest validation, permission grants,
sandboxed TitanAPI access and the full install/load/unload lifecycle.

## Bundled plugins

- `hello-titan/` — the Phase 4 example plugin (016 verification: "Example
  Plugin Loads"): a real application plugin with a manifest, React view and
  lifecycle hooks.

## Adding a plugin

1. Create `plugins/<your-plugin>/manifest.json` (003 section 7 contract —
   id, version, category, entry, permissions, dependencies, minTitanVersion).
2. Create the entry module `plugins/<your-plugin>/src/main.tsx` exporting
   `definePlugin({ app, component, onLoad, onActivate, onDeactivate, onUnload })`.
3. Restart the shell: the plugin service discovers the directory at build
   time (Vite `import.meta.glob`), installs it on first boot and registers
   its app in the App Catalog. See `hello-titan/README.md` for the full path.

## Marketplace packages (`marketplace/`)

The Phase 11 bundled package registry lives one level deeper, in
`plugins/marketplace/<package-id>/` — deliberately outside the bundled
plugin source's one-level glob, so nothing auto-installs at boot. These
packages install only through the Marketplace pipeline (validation →
security scan → permission review → install → register → load →
activate; 014 sections 12, 18-19). See `marketplace/README.md` for the
catalog and the signing workflow.
