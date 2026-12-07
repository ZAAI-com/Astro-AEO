---
"astro-aeo": patch
---

Bug fixes:

- The analytics README no longer says that the OpenTelemetry sink's OTLP endpoint receives contiguous delta points. The intervals are contiguous when generated, but events are posted concurrently, so points with the same attributes can arrive out of order, and a failed post leaves a gap. The README now says so, notes that a collector that needs ordered delta points can drop a late one, and points to a meter-backed sink for ordered, batched export. Behavior is unchanged.
