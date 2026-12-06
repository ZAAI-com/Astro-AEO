---
"astro-aeo": patch
---

Analytics sinks:

- The OpenTelemetry sink's OTLP endpoint now receives delta points with a real time interval. Each point starts where the previous point with the same attributes ended (the first one when the server started), instead of a zero-length interval that the OpenTelemetry data model reads as a reset. Two requests in the same millisecond now produce distinct points one nanosecond apart, so a collector no longer sees them as duplicates.
