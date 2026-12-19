# Attribution

dsh-purge Community is an independently maintained fork of **dsh-purge**, original author **小杨 / YuJunZhiXue**:
https://github.com/YuJunZhiXue/dsh-purge

Original copyright and MIT license remain in LICENSE. The repository preserves upstream history and source attribution. Upstream README text is retained under docs/upstream. This fork is free and not offered for paid resale; it is not endorsed by or an official release of the upstream author.

The native settings UI was derived from the original 1.1.71 client and subsequently separated and integrated into this community distribution. Existing third-party notices under docs/redteam-upstream-LICENSE and docs/redteam-upstream-DISCLOSURE remain applicable to their respective material.

The following upstream improvements were selectively adapted, not vendored as a whole. Their licenses apply to the credited portions; mention here does not imply endorsement by those projects.

- **ZiDuNet/dsh-purge v1.3.1** (`752e66481f7fb3cfff846da2055dd2f9c0ebab4c`, Apache-2.0, NOTICE © 2026 HunYiSage): the visibility-aware polling and header patch-health badge concepts were independently rewritten for this fork's React panel and runtime-evidence fields (`packages/purge-panel/src/shared/polling.js`, `packages/purge-panel/src/components/patch-health-badge.js`). The REA on-demand discipline was adapted from `lib/capability-protocol.js` into the shared role protocol, with its stale tool-count detail removed and the original three role variants preserved. The upstream license and NOTICE are retained under `docs/third-party-ZiDuNet-LICENSE.txt` and `docs/third-party-ZiDuNet-NOTICE.txt`.
- **realMisakaMikoto/dsh-purge v1.2.6** (`be7795834d91d647430a80231dc719488726d438`, MIT, copyright notice retained in the root license): the narrow missing-tracked-file recovery idea from `lib/update-transaction.js` was adapted into this fork's updater in `lib/update-install.js`, scoped to `COPY_NAMES` and its existing rollback workflow. The upstream MIT text is retained at `docs/third-party-realMisakaMikoto-LICENSE.txt`.

Community contributors and their contributions are recorded in [CONTRIBUTORS.md](CONTRIBUTORS.md).

The test fixture `test/fixtures/agent-loop-022-native.json` contains method bodies from DeepSeek Harness `@deepseek-ai/dsh-agent-loop` 0.2.2-rc.1. Its original MIT license is preserved in `test/fixtures/agent-loop-022-LICENSE`. These methods are used only for isolated contract tests.
