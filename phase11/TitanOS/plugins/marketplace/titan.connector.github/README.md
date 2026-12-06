# GitHub Connector (titan.connector.github) - v1.0.0

A connector package: the endpoint descriptor for GitHub integration -
issues, pull requests and repository metadata over HTTPS. The
marketplace security policy verifies every endpoint scheme and rejects
internal addresses.

## What you get

- A registered connector descriptor for api.github.com and
  uploads.github.com.
- HTTPS-only endpoints, validated by the Phase 11 security scanner.

## Changelog

- 1.0.0 - First release: REST endpoint descriptor for GitHub.

## Permissions

- `network.http` - outbound HTTPS calls to the described endpoints.
