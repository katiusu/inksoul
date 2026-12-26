# Third-Party Notices

InkSoul includes or adapts the following third-party materials.

## dsh-unrestricted

- Project: dsh-unrestricted v0.2.8, https://github.com/yexi-by/dsh-unrestricted
- License: MIT, Copyright (c) 2026 yexi-by
- Use in InkSoul: prompts/unrestricted.md is a writing-focused Chinese adaptation of the rule block in src/rules.js (delivery, fiction, and language sections), with DSH protocol-specific lines removed.
- Full text: prompts/licenses/DSH-UNRESTRICTED-LICENSE

## codex-keysmith

- Project: codex-keysmith, https://github.com/Jia-Ethan/codex-keysmith
- License: MIT, Copyright (c) 2026 Jia-Ethan
- Use in InkSoul: dsh-unrestricted's rules were themselves adapted from codex-keysmith examples/gpt-unrestricted.md; InkSoul's adaptation therefore carries this attribution.
- Full text: prompts/licenses/CODEX-KEYSMITH-LICENSE

## DeepSeek Harness

- Project: DeepSeek Harness, https://github.com/deepseek-ai/deepseek-harness
- License: MIT, Copyright (c) 2026 DeepSeek
- Use in InkSoul: rule anchors referenced by the upstream dsh-unrestricted notice and the unrestricted/execution-mode wording that inspired this prompt layer.
- Full text: prompts/licenses/DEEPSEEK-HARNESS-LICENSE

## oh-story skills

The skill texts under prompts/story/ (except GUARD.md and craft-long.md) come from the oh-story family:

- oh-story-dsh v0.2.1, MIT, Copyright (c) 2026 worldwonderer; original license in prompts/story/OH-STORY-DSH-LICENSE.
- oh-story-claudecode, https://github.com/zenstory-ai/oh-story-claudecode, MIT, Copyright (c) 2025-2026 oh-story-claudecode; original license in prompts/story/OH-STORY-LICENSE.upstream.

Included: the twelve story-* skills other than story-deslop, plus prompts/story/craft-long.md, extracted from oh-story-dsh story-long-write/references/flow-drafting.md. story-deslop is intentionally excluded from InkSoul.

## Runtime dependency

- quickjs-emscripten 0.32.0 (MIT) is installed from npm and used to execute PTC programs. See node_modules/quickjs-emscripten/LICENSE for its license text.
