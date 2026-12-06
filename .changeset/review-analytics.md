---
"astro-aeo": patch
---

Analytics sinks:

- The OpenTelemetry sink's OTLP endpoint now receives delta points with a real time interval. Each point starts where the previous point with the same attributes ended (the first one when the server started), instead of a zero-length interval that the OpenTelemetry data model reads as a reset. Two requests in the same millisecond now produce distinct points one nanosecond apart, so a collector no longer sees them as duplicates.
- A webhook or OpenTelemetry `headers` entry named `content-type` (any letter case) is now skipped when the sink resolves header secrets, and the configuration logs a warning that it is ignored. The sink always sends its own content type, so the header was never used, but when its environment variable was unset every event logged "analytics delivery failed".
- On macOS and Linux, a `jsonl` path with a backslash in a folder name, such as `logs\archive/events.jsonl`, now writes to the folder named `logs\archive`. The sink used to create `logs/archive/` instead and then fail every delivery.
- The analytics README now says that the `jsonl` sink's symlink refusal is best effort: a folder on the path swapped for a symlink while an event is being written can still be followed, which needs write access to the project directory while the server runs. Behavior is unchanged.
