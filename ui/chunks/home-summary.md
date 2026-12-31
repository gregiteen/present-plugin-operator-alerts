---
type: ui-chunk:chunk
plugin: operator-alerts
id: home-summary
title: Alert summary
description: Minimized count of reviewed and unreviewed incidents for the local global operator.
timestamp: "2026-12-31T16:00:00Z"
intents: [review alert counts, check critical incidents, refresh operator alert summary]
surfaces: [page, right]
panel: home
operations: [home-summary]
data: ["home-summary:/unreviewed", "home-summary:/critical"]
---
<section data-design-component="dispatch-note" aria-label="Alert summary">
  <h2>Alerts</h2>
  <p>Read count-only operator incident evidence. Reviewing incidents remains a separate authorized action.</p>
</section>
