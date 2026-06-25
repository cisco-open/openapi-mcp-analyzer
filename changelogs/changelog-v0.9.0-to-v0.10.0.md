## Version 0.10.0 - 2026-03-14


MINOR release with 1 new feature and 3 updates.

- **Breaking Changes**: 0
- **New**: 1 features added
- **Updates**: 3 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.

### Summary

#### Tools (4)

**New:**
- [Tool `browse_lint_results`](#browse_lint_results): added

**Updates:**
- [Tool `get_lint_results`](#get_lint_results): description changed
- [Tool `get_lint_results`](#get_lint_results): description changed for parameter `format`
- [Tool `get_lint_results`](#get_lint_results): parameter `enum` enum values changed

---

### Detailed Changes

#### Tools

##### `browse_lint_results`

- added

  - **After**: {
  "name": "browse_lint_results",
  "description": "Purpose: Navigate and explore lint results page by page with filtering. Use after calling get_lint_results with format=\"stats\" to understand the scope.\n\nUse when:\n- You need to drill down into specific categories of lint issues\n- The total issue count is large (100+) and you want to explore in batches\n- You want to focus on errors first, then warnings, or a specific rule\n\nWorkflow:\n1. Call get_lint_results(format=\"stats\") to see total counts and rule breakdown\n2. Call browse_lint_results to page through specific subsets\n3. Summarize findings after sampling representative pages\n\nFiltering:\n- severity: Focus on errors (0), warnings (1), info (2), or hints (3)\n- rule: Focus on a specific rule ID (from the stats ruleBreakdown)\n- pathPrefix: Focus on issues in a specific API path (dot-separated, e.g. \"paths./pets\")\n- Filters can be combined (AND logic)\n\nPagination:\n- page: 1-indexed page number (default: 1)\n- pageSize: items per page (default: 50, max: 200)\n\nReturns: Filtered issues array + pagination metadata + full job summary (always)",
  "inputSchema": {
    "type": "object",
    "properties": {
      "jobId": {
        "type": "string",
        "description": "The job ID returned from lint_document"
      },
      "page": {
        "type": "number",
        "description": "Page number, 1-indexed (default: 1)"
      },
      "pageSize": {
        "type": "number",
        "description": "Issues per page (default: 50, max: 200)"
      },
      "severity": {
        "type": "number",
        "description": "Filter by severity: 0=error, 1=warn, 2=info, 3=hint"
      },
      "rule": {
        "type": "string",
        "description": "Filter by rule ID (exact match from stats ruleBreakdown)"
      },
      "pathPrefix": {
        "type": "string",
        "description": "Filter issues whose path starts with this prefix (dot-separated, e.g. \"paths./pets\")"
      }
    },
    "required": [
      "jobId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}


##### `get_lint_results`

- description changed

  | Before | After |
  |--------|-------|
  | …<br><br>Use when:<br>- get_lint_status shows status "completed"<br>- You need the full issue list, a summary, or just the issues<br><br>Behavior:<br>- Only works on completed jobs; returns error if job is still running<br>- format="summary" for high-level counts, "issues-only" for just findings, "full" (default) for everything<br><br>Returns:<br>- Full: jobId, status, summary, issues array with severity/path/message<br>- Summary: jobId, status, aggregated counts<br>- Issues-only: jobId, issues array | …<br><br>IMPORTANT — Scalability workflow:<br>- For any job, start with format="stats" to see total counts and rule breakdown<br>- If totalIssues > 100, do NOT use format="full" — use browse_lint_results instead<br>- The "stats" format shows which rules produce the most issues and which paths are most affected<br><br>Formats:<br>- "stats": Aggregated statistics only — rule breakdown, severity counts, top paths (RECOMMENDED FIRST CALL)<br>- "summary": Job summary with counts only (no individual issues)<br>- "issues-only": All issues array (WARNING: can be very large for big documents)<br>- "full": Complete result including execution details (WARNING: can be very large)<br><br>Returns:<br>- Stats: jobId, status, summary, ruleBreakdown array, topPaths array<br>- Summary: jobId, status, aggregated counts<br>- Issues-only: jobId, issues array<br>- Full: Complete lint job result |


- description changed for parameter `format`

  | Before | After |
  |--------|-------|
  | Result format (default: "full") | Result format. Use "stats" first for large results. Default: "full". |


- parameter `enum` enum values changed

  | Before | After |
  |--------|-------|
  | …<br>    "summary",<br>    "issues-only"<br>  ],<br>  "description": "Result format (default: \"full\")"<br>} | …<br>    "summary",<br>    "issues-only",<br>    "stats"<br>  ],<br>  "description": "Result format. Use \"stats\" first for large results. Default: \"full\"."<br>} |

