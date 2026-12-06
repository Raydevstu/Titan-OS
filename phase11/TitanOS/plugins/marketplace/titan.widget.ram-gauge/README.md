# RAM Gauge (titan.widget.ram-gauge) - v1.0.0

A widget package: registers a RAM usage gauge widget type and adds one
instance to the active dashboard on install. Rendered live from the
monitoring pipeline (Phase 5) with a realtime refresh policy.

## What you get

- A marketplace widget type (`marketplace.ram-gauge`) in the registry.
- One live gauge instance placed on the active dashboard.

## Changelog

- 1.0.0 - First release: RAM usage gauge fed by the monitoring
  pipeline.

## Permissions

- `monitoring.read` - reads system metrics for the gauge.
