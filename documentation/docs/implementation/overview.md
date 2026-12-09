---
title: Implementation reference
---

# Implementation reference

This area preserves useful implementation and historical governor documentation while the public engine API is prepared for 8.0.0. **Documentation visibility does not make an internal function a supported package API.**

Start with the [engine API transition and per-method dispositions](/docs/implementation/engine-api-transition-8). Each entry records the 8.0.0 disposition: a removed engine route returns `ERR_METHOD_REMOVED`, a retained route still answers, and where a supported replacement exists (`tools.*`, `availability.*`, `simulationGovernor.*` and similar) the page names it.

Concise signatures, effects and invariants belong beside source implementations. These pages retain explanations, migration context and links; supported standalone functions must remain discoverable as supported API when their dispositions are decided.
