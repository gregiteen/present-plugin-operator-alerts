---
type: ui-chunk:chunk
plugin: operator-alerts
id: responder
title: Automatic failure response
description: Review automatic investigations, verify repair ownership, reconcile response outcomes, and change responder policy deliberately.
timestamp: "2026-12-03T06:37:00Z"
intents: [inspect automatic alert investigations, check failure response policy, enable or pause the alert responder, reconcile responder outcomes, verify local repair owner]
surfaces: [page, right]
operations: [responder, responder-reconcile, responder-owner]
data: ["responder:/config/enabled"]
---
<section data-design-component="dispatch-note" aria-label="Automatic failure response">
  <h2>Automatic failure response</h2>
  <p>Run <code>present alerts responder status</code> to see whether investigations are enabled, <code>responder-reconcile</code> to verify outcomes and recover missed dispatches, and <code>responder-owner</code> to verify a registered local repair owner.</p>
  <p>Review cooldowns and limits before enabling automatic investigations. Run <code>present alerts responder disable</code> to pause new investigations.</p>
</section>