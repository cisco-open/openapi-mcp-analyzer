## Version 0.9.0 - 2026-03-04


MINOR release with 1 new feature.

- **Breaking Changes**: 0
- **New**: 1 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.

### Summary

#### Tools (1)

**New:**
- [Tool `create_batch`](#create_batch): parameter `rulesetNames` added

---

### Detailed Changes

#### Tools

##### `create_batch`

- parameter `rulesetNames` added

  - **After**: {
  "required": false,
  "type": "array",
  "items": {
    "type": "string"
  },
  "description": "Lint against multiple rulesets in one batch (e.g., [\"pubhub\", \"spectral-oas\"]). Takes priority over rulesetName."
}

