# Marketplace packages

The bundled package registry of the Phase 11 Marketplace (016-MVP-
Implementation-Roadmap; 014-Plugin-Marketplace-and-Extension-Ecosystem-
Spec). Every package ships a manifest (the 014 section 8 contract), a
data asset payload where the category needs one, this documentation and
a SHA-256 signature over the canonical manifest + asset + documentation
JSON. Application packages additionally ship their real React entry
module.

These directories are NOT auto-installed at boot: the bundled plugin
source only discovers `plugins/*/manifest.json` (one level), while the
marketplace discovers `plugins/marketplace/*/` on demand. Packages
install only through the marketplace pipeline: validation, security
scan, permission review, install, register, load, activate (014 section
12).

## Catalog

| Package | Category | Version | What install does |
| --- | --- | --- | --- |
| `titan.clock` | application | 1.1.0 (1.0.0 retained) | Installs the Clock app through the plugin loader |
| `titan.units` | application | 1.0.0 | Installs the Unit Converter app through the plugin loader |
| `titan.theme.ocean-blue` | theme | 1.0.0 | Applies the ocean token palette |
| `titan.theme.cyberpunk` | theme | 1.0.0 | Applies the cyberpunk token palette |
| `titan.agent.research-pro` | agent | 1.0.0 | Registers Research Pro into the Agent Registry |
| `titan.widget.ram-gauge` | widget | 1.0.0 | Registers the widget type + adds a gauge to the active dashboard |
| `titan.template.executive` | template | 1.0.0 | Creates the Executive Overview dashboard |
| `titan.connector.github` | connector | 1.0.0 | Registers the GitHub endpoint descriptor |

## Signing

`scripts/sign-marketplace.mjs` recomputes every signature from the
canonical JSON (sorted keys, no whitespace) of manifest + asset +
documentation. Run it after editing any package file; the security
scanner rejects any package whose recomputed digest diverges (014
sections 17-18).
