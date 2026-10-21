# Skill Application Router activation review

## Decision

**Keep the Skill Application Router inactive as a project-wide skill-selection
policy.** The canonical package is suitable as a reviewed source of guidance,
but its presence does not authorize or implement activation. Revisit activation
only after explicit owner approval and verification of the project-specific
routing and host capabilities it relies on.

This is a decision to defer activation, not a rejection of the router's
approach. No runtime mirror, active policy, task plan, or platform setting was
changed.

## Review findings

- The installed package identifies itself as `skill-application-router` and
  distinguishes Invoke, Install, Apply contract, and Audit. It requires exact
  canonical skill resolution, full instruction/reference review, target
  precedence, explicit authorization, and evidence-based reporting.
- It preserves report-only and read-only boundaries, and does not treat a
  skill's presence as proof that its behavior is implemented or enforced.
- Independent review is conditional: it requires an owner selection or an
  identifiable already-approved requirement. Ordinary Install/Apply language
  does not select a reviewer.
- When review is selected or required, the package sets substantial handoff
  requirements: immutable baselines, complete payload readback, duplicate and
  uncertain-write recovery, real dependencies, delivery readiness, and current
  evidence. The package explicitly warns that these are host requirements, not
  proof that the host provides the required interfaces.
- Failure Gate Unified instructions are conditional on actual adoption. Merely
  installing the router or gate definition does not activate a gate, authorize
  maintenance, or establish a live policy pin.
- The package manifest's nine listed files and their recorded sizes and hashes
  match the installed package; there are no unlisted package files.
- The repository's `.replit` setting `deployment.router = "application"` is a
  deployment setting, not evidence of a skill-selection integration. No
  project-specific active selector or `.local/custom_skills` runtime mirror for
  this router was found during this review.

## Safeguards required before activation

1. Obtain explicit owner approval for project-wide activation in a separately
   scoped change. Do not infer approval from this review, installation, or a
   request to invoke the router for one task.
2. Keep `.agents/skills/skill-application-router/` as the authoritative source.
   Do not promote, copy, or hand-edit runtime mirrors as part of activation.
   Any authorized runtime integration must use its supported source-to-runtime
   process and preserve canonical-source precedence.
3. Verify routing behavior against actual project requests, including exact
   skill identity, ambiguity and missing-source stops, target-skill precedence,
   and preservation of Invoke/Install/Apply/Audit boundaries.
4. Keep independent verification opt-in unless an identifiable approved
   requirement already requires it. Preserve existing required verifiers;
   never create, cancel, activate, rewrite, or waive tasks just because the
   router was enabled.
5. Verify real host support before relying on task creation, durable plan
   readback, dependency enforcement, readiness, or recovery. If a required
   capability is unavailable, report the affected work as blocked rather than
   inventing an API or treating a Markdown plan as a platform task.
6. Apply Failure Gate Unified only where adoption is independently established,
   using its actual authorized maintenance or ordinary admission route. Do not
   let router activation itself change gate policy, tier workloads, approvals,
   or validation commands.

## Reconsideration gate

Reconsider activation after the existing routing-check work has established
that requests reach the correct canonical guidance, the applicable negative
paths are covered, and the owner explicitly approves the activation change.
Any selected-review workflow must separately demonstrate its required host
handoff and readiness protections before being represented as operational.
