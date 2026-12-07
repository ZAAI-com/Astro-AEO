---
"astro-aeo": patch
---

Bug fixes:

- The analytics README no longer says that the OpenTelemetry sink's OTLP endpoint receives contiguous delta points. The intervals are contiguous when generated, but events are posted concurrently, so points with the same attributes can arrive out of order, and a failed post leaves a gap. The README now says so, notes that a collector that needs ordered delta points can drop a late one, and points to a meter-backed sink for ordered, batched export. Behavior is unchanged.
- A plugin diagnostic whose `severity` is a getter that returns a different value on each read could pass validation as `warning` and then be recorded with an invalid severity, so the diagnostic was later dropped without a word. Each diagnostic's `code`, `message` and `severity` are now read once, and the diagnostic keeps the value that was checked. Only plugins that return such changing objects notice.
- The GitHub Action now removes a file already at `sarif-file` before it runs the audit. Before, when the audit failed before writing its report (a configuration error, or `npx` failing to start it), a report left from an earlier run (committed, cached, on a self-hosted runner's workspace, or from a second run of the action in one job) was uploaded to code scanning as if it were new. Now only a report written by this run is uploaded; the job still fails with the audit's exit status.
