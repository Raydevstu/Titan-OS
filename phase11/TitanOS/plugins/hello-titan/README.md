# hello-titan

The Phase 4 example plugin (016-MVP-Implementation-Roadmap verification:
"Example Plugin Loads"). It is a real application plugin that travels the
full framework path:

1. **Discover** - the plugin service globs `plugins/*/manifest.json` and the
   entry module at build time (Vite `import.meta.glob`).
2. **Validate** - the manifest passes the strict zod schema
   (`@titan/validation`), then the semver compatibility gate against the
   running shell.
3. **Install** - the loader registers the record, grants the declared
   permission (`notes.read`) and persists to the `plugins` table.
4. **Load + activate** - the sandbox wraps the entry module; `onLoad` and
   `onActivate` run guarded; the React view registers into the App Catalog
   through the same `AppRegistry` the system apps use.
5. **Unload** - `onDeactivate` / `onUnload` run, the sandbox disposes owned
   subscriptions and the app unregisters.

## Layout

```
hello-titan/
├── manifest.json    # plugin contract (003 section 7)
└── src/
    └── main.tsx     # entry: definePlugin({ app, component, hooks })
```

## Authoring notes

- `definePlugin` and the hook types come from the authoring SDK
  (`packages/sdk/src/plugin-authoring.ts`), imported relatively - a plugin
  directory is not a workspace package.
- `ctx.api` is the sandboxed TitanAPI facade. `notes.read` is granted, so
  `ctx.api.notes` resolves the moment the notes module ships (Phase 7);
  today it reports the module as unavailable in this build.
- Event-bus usage is metered: subscriptions are capped, publishes counted,
  and samples land in the `plugin_metrics` table.
