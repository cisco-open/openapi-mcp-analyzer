## Version 1.0.0-rc3 - 2026-06-12


PATCH release with 2 changes.

- **Breaking Changes**: 0
- **New**: 0 features added
- **Updates**: 2 features changed
- **Deleted**: 0 features removed

This release focuses on maintenance and improvements.

### Summary

#### Tools (2)

**Updates:**
- [Tool `get_lint_reproduce`](#get_lint_reproduce): description changed
- [Tool `create_batch`](#create_batch): description changed

---

### Detailed Changes

#### Tools

##### `get_lint_reproduce`

- description changed

  | Before | After |
  |--------|-------|
  | …<br><br>Returns step-by-step Markdown instructions to reproduce the lint results using only the native Spectral CLI (without Spectify). Useful for:<br>- Troubleshooting lint failures locally<br>- Sharing reproducible lint steps with team members<br>- Fixing OpenAPI documents before re-submitting to Spectify<br><br>… | …<br><br>Returns step-by-step Markdown instructions to reproduce the lint results using only the native Spectral CLI (without the linting orchestrator). Useful for:<br>- Troubleshooting lint failures locally<br>- Sharing reproducible lint steps with team members<br>- Fixing OpenAPI documents before re-submitting to the linting orchestrator<br><br>… |


##### `create_batch`

- description changed

  | Before | After |
  |--------|-------|
  | …<br>- Resolves documents: provide documentIds explicitly, OR use filter params (tags, organization, name, isLatest, uploadedAfter/Before)<br>- Manages concurrency and retries internally (handles Spectify capacity limits)<br>- continueOnError=true (default): partial results available even if some documents fail<br>… | …<br>- Resolves documents: provide documentIds explicitly, OR use filter params (tags, organization, name, isLatest, uploadedAfter/Before)<br>- Manages concurrency and retries internally (handles orchestrator capacity limits)<br>- continueOnError=true (default): partial results available even if some documents fail<br>… |

