# Changelog

## 0.8.0 — 2026-12-13

- Rebuilt the Russian admin console with adaptive device rows, favorites, search, filters, a device drawer and keyboard-accessible confirmations.
- Added task, transfer and event summaries. Event summaries omit command arguments and output.
- Released temporary viewer uploads after success or failure. Preserved original Python files when an HTTP body is shorter than advertised.
- Isolated result retries on Windows. Added cancellation checks during file transfer and archive preparation.
- Moved the browser viewer template into its own relay module.

The relay and its browser assets ship together. Restart the Windows or Python agent through the usual local launch flow to load the updated client code. An already-running agent keeps its current version.

## 0.7.0

- Previous release line with session recovery, viewer controls and encrypted temporary file storage.
