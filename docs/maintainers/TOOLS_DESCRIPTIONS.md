# MCP Tool Description Standard

## Purpose

Define a **consistent, model-agnostic format** for MCP tool descriptions that improves tool selection, parameter usage, and reliability across agents and clients.

MCP specifies `description` as a human-readable string, but does **not** define markup or tags (e.g., `<instructions>`). Treat the description as a prompt-facing hint, not protocol-enforced behavior.

---

## Why this standard

Clear tool descriptions materially improve agent tool-use quality. 

Anthropic’s tool-use guidance explicitly recommends detailed descriptions covering what a tool does, when to use it, parameters, and caveats.

This standard ensures:

* **Portability** across MCP clients/vendors
* **Consistency** for authors and reviewers
* **Lintability** in CI
* **Lower ambiguity** for agents

---

## Scope

Applies to all MCP server tool definitions at Cisco that expose:

* `name`
* `description`
* `inputSchema` / `outputSchema` (where applicable)

---

## Description format

Use **plain text with section headers** in this exact order:

1. **Purpose**
2. **Use when**
3. **Do not use when**
4. **Inputs**
5. **Behavior**
6. **Returns**
7. **Examples** (recommended; required for complex tools)


### Canonical template

```text
Purpose:
<1–2 sentences: what the tool does and what domain/resource it operates on.>

Use when:
- <Primary use case>
- <Secondary use case>
- <Disambiguator vs similar tool>

Do not use when:
- <When another tool is more appropriate>
- <When prerequisites are missing>

Inputs:
- <param_name>: <Meaning, format, units, semantics>
- <param_name>: <Optionality / default behavior>

Behavior:
- <Matching behavior, defaults, sorting, pagination, case sensitivity>
- <Important caveat/limitations>
- <What the tool does NOT do>

Returns:
- <High-level output shape>
- <Most useful fields for downstream reasoning>
- <Null/omission behavior if relevant>

Examples:
- User intent: "<example ask>"
  Tool fit: <why this tool; optional parameter mapping>
- User intent: "<example ask>"
  Tool fit: <why this tool>
```

---

## Authoring rules

### Required

* Use the exact header names above.
* Explain **when to use** and **when not to use** the tool.
* Document agent-relevant behaviors (matching, defaults, pagination, truncation).
* Describe what the tool **returns at a useful level**, not every field.
* Keep schema truth in `inputSchema`; keep intent/semantics in `description`.

### Recommended

* Include 1–3 examples for tools with:

  * > 3 parameters
  * nested inputs
  * format-sensitive inputs
  * ambiguous overlap with other tools
* Prefer concise bullets over prose blocks.
* Use stable, domain-specific terminology (avoid vague verbs like “handle/manage/process”).

### Avoid

* XML tags like `<instructions>` in the portable standard (not part of MCP).
* Hidden policy or authorization logic in descriptions.
* Descriptions that contradict schema optionality/defaults.
* Long implementation details irrelevant to tool selection.

---

## Security and trust note

Tool descriptions are **assistive hints**, not a security boundary. 

Enforce authz/authn and business rules server-side. 

MCP tool metadata is not a substitute for enforcement.

---

## Vendor-specific optimization (optional)

If a specific deployment targets Claude and testing shows benefit, XML-like tags may be added in a **derived vendor-specific render**, because Anthropic recommends XML tags for prompt structuring in some contexts. 

Keep Cisco’s **canonical source** in the portable plain-text format above.

---
## Compact variant

The full 7-section template is the canonical standard. In practice, many MCP tools do not benefit from all sections. This compact variant reduces token cost while preserving the properties that matter most for agent tool-use quality: **when to call**, **what happens**, and **what comes back**.

### Rationale

| Concern | Resolution |
|---|---|
| **Inputs** section duplicates `inputSchema` | Zod `.describe()` already provides per-parameter semantics. Agents read `inputSchema` natively. Skip **Inputs** unless a parameter has non-obvious semantics (e.g., units, format, interaction with other params). |
| **Do not use when** is often the inverse of **Use when** | Skip unless there is a genuinely confusing overlap with another tool (e.g., `lint_document` vs `create_batch`). |
| **Examples** add tokens for simple tools | Include only when a tool has >3 parameters, nested inputs, or ambiguous overlap. |
| **Purpose** + **Use when** + **Behavior** + **Returns** cover 95% of value | These four sections drive tool selection, correct invocation, and result interpretation — the three agent failure modes. |

### Compact template

```text
Purpose:
<1–2 sentences: what the tool does, which resource it operates on, and how it relates to adjacent tools in a workflow.>

Use when:
- <Primary use case>
- <Disambiguator vs similar tool, if any>

Behavior:
- <Sync/async, caching, pagination, defaults>
- <Error modes the agent should handle>
- <Important caveat or limitation>

Returns:
- <High-level output shape>
- <Key fields for downstream reasoning>
- <Error shapes if distinct from generic errors>
```

Omitted sections may be added back on a per-tool basis when they carry information not available elsewhere (e.g., `Inputs` for a parameter whose semantics differ from its schema description, `Do not use when` for a confusing tool pair).

### Migration strategy

1. **Prioritize complex tools** — tools with async workflows, multiple output formats, capacity/retry semantics, or >5 parameters.
2. **Leave simple tools alone** — single-purpose tools with 1–2 parameters and obvious behavior (e.g., `get_schemas`, `get_security_schemes`) are well-served by a single sentence.
3. **Incremental adoption** — migrate one tool group at a time (e.g., lint trio → batch tools → extraction tools) and measure contract diff quality.

### Example: lint_document (before → after)

**Before** (single sentence):
```text
Submit an OpenAPI document for asynchronous linting analysis using Spectify. Returns a job ID for polling status and results. Linting may take 30-60 seconds for large documents.
```

**After** (compact variant):
```text
Purpose: Submit an OpenAPI document for asynchronous linting. Returns a job ID to poll with get_lint_status, then retrieve results with get_lint_results.

Use when:
- Linting a single document against a specific or default ruleset
- You need the job ID for status polling

Behavior:
- Asynchronous: returns immediately with a job ID; linting runs in background (30-60s for large docs)
- Cached: identical requests return the cached job ID unless options.forceRun=true
- Capacity: under high load, returns error "ServerAtCapacity" with retryAfter (seconds). Wait and resubmit.
- For bulk linting (>5 documents), prefer create_batch which manages concurrency and retries internally.

Returns:
- jobId, status, rulesetName, rulesetVersion on success
- ServerAtCapacity error with retryAfter, activeJobs, maxJobs under load
```

The after version is ~100 tokens longer but eliminates the need for an agent to discover async behavior, caching semantics, capacity handling, and the lint trio workflow through trial and error.

---
## Review checklist (human + CI)

A tool description passes if it:

* [ ] Has all required sections
* [ ] Matches schema semantics (optional/defaults/constraints)
* [ ] States when to use / not use
* [ ] Documents key behavior and limitations
* [ ] Explains return shape and high-signal fields
* [ ] Includes examples if complex
* [ ] Avoids vendor-specific markup in portable mode

---

[1]: https://modelcontextprotocol.io/specification/2025-11-25/server/tools "Tools - Model Context Protocol"
[2]: https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use "How to implement tool use - Claude API Docs"
