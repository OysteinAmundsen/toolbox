# Changelog

## [2.7.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.7.1...grid-angular-2.7.2) (2027-01-02)


### Bug Fixes

* **grid-angular/grid-react/grid-vue:** render rows pushed before a copied array is assigned ([#1071](https://github.com/OysteinAmundsen/toolbox/issues/1071)) ([#1082](https://github.com/OysteinAmundsen/toolbox/issues/1082)) ([c13871a](https://github.com/OysteinAmundsen/toolbox/commit/c13871a5962d78d557c08218e7f1fe7b7f1b05f7))
* **grid:** stop value-only rows syncs from overwriting earlier host rows ([#1080](https://github.com/OysteinAmundsen/toolbox/issues/1080)) ([#1126](https://github.com/OysteinAmundsen/toolbox/issues/1126)) ([a31a2d5](https://github.com/OysteinAmundsen/toolbox/commit/a31a2d5314039ce27d2a780b2c82e639df023203))

## [2.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.7.0...grid-angular-2.7.1) (2026-12-16)


### Bug Fixes

* **grid-angular:** add tbw-prefixed copy/paste/undo/redo/render outputs ([#815](https://github.com/OysteinAmundsen/toolbox/issues/815)) ([#1036](https://github.com/OysteinAmundsen/toolbox/issues/1036)) ([0dec432](https://github.com/OysteinAmundsen/toolbox/commit/0dec432c5824a94ae65364ad8f48e64ebd546416))
* **grid-angular:** preserve feature plugins on unrelated updates ([#816](https://github.com/OysteinAmundsen/toolbox/issues/816)) ([#1026](https://github.com/OysteinAmundsen/toolbox/issues/1026)) ([38fa309](https://github.com/OysteinAmundsen/toolbox/commit/38fa309401a2b1e698fdf44036dd8cb6447cfc26))

## [2.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.6.5...grid-angular-2.7.0) (2026-12-04)


### Features

* **grid-angular/grid-vue:** accept an explicit grid target in feature accessors ([#891](https://github.com/OysteinAmundsen/toolbox/issues/891)) ([#986](https://github.com/OysteinAmundsen/toolbox/issues/986)) ([55071ee](https://github.com/OysteinAmundsen/toolbox/commit/55071ee047c051f4d94b19fe721f0d5161dc1e1d))


### Bug Fixes

* **grid-angular:** commit BaseGridEditor edits once with an explicit (commit) binding ([#817](https://github.com/OysteinAmundsen/toolbox/issues/817)) ([#943](https://github.com/OysteinAmundsen/toolbox/issues/943)) ([a86783d](https://github.com/OysteinAmundsen/toolbox/commit/a86783d844c01279e16c7371b3fe98f8c4e84d8d))
* **grid-react:** apply columns-prop renderers, GridTypeProvider format and deprecate onRowsChange ([#828](https://github.com/OysteinAmundsen/toolbox/issues/828)) ([#944](https://github.com/OysteinAmundsen/toolbox/issues/944)) ([6cd254a](https://github.com/OysteinAmundsen/toolbox/commit/6cd254a4a473692d1a1476f1d16db29fd1042bee))
* **grid-vue:** resolve the grid for composables called in the component that renders TbwGrid ([#834](https://github.com/OysteinAmundsen/toolbox/issues/834)) ([#945](https://github.com/OysteinAmundsen/toolbox/issues/945)) ([99cf9e0](https://github.com/OysteinAmundsen/toolbox/commit/99cf9e0b56a3b8c965c49dd40273b69d62ea0707))
* **grid:** make every plugin icon themable; submenu arrow supports -mask ([#938](https://github.com/OysteinAmundsen/toolbox/issues/938)) ([#941](https://github.com/OysteinAmundsen/toolbox/issues/941)) ([292ba97](https://github.com/OysteinAmundsen/toolbox/commit/292ba97e2e1ce6ba5d89cce460c765432b8fcf0a))

## [2.6.5](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.6.4...grid-angular-2.6.5) (2026-12-03)


### Bug Fixes

* **grid-angular:** destroy recycled renderer views and components ([#813](https://github.com/OysteinAmundsen/toolbox/issues/813)) ([#905](https://github.com/OysteinAmundsen/toolbox/issues/905)) ([34ba478](https://github.com/OysteinAmundsen/toolbox/commit/34ba4783ae007e0454d10a340179c91cba949cd9))
* **grid-angular:** isolate per-grid template adapters ([#812](https://github.com/OysteinAmundsen/toolbox/issues/812)) ([#908](https://github.com/OysteinAmundsen/toolbox/issues/908)) ([a87941c](https://github.com/OysteinAmundsen/toolbox/commit/a87941c0dca695c3ccbc8203a5f13c727a2c8e01))
* **grid-angular:** map FormArray rows by identity ([#814](https://github.com/OysteinAmundsen/toolbox/issues/814)) ([#902](https://github.com/OysteinAmundsen/toolbox/issues/902)) ([2cac932](https://github.com/OysteinAmundsen/toolbox/commit/2cac932057a389cf22d6fee6ed2153686d0d377d))

## [2.6.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.6.3...grid-angular-2.6.4) (2026-11-27)


### Bug Fixes

* **grid-angular/grid-react:** clear disabled features ([#684](https://github.com/OysteinAmundsen/toolbox/issues/684)) ([#699](https://github.com/OysteinAmundsen/toolbox/issues/699)) ([44187a9](https://github.com/OysteinAmundsen/toolbox/commit/44187a9813b98781b94801e14c2e178cafa3f3b6))

## [2.6.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.6.2...grid-angular-2.6.3) (2026-10-23)


### Bug Fixes

* **undo-redo/grid-angular/grid-react/grid-vue:** emit undo/redo from programmatic calls and add history-change event ([#563](https://github.com/OysteinAmundsen/toolbox/issues/563)) ([#566](https://github.com/OysteinAmundsen/toolbox/issues/566)) ([1aacb63](https://github.com/OysteinAmundsen/toolbox/commit/1aacb63023c94deef5b160deafcb50e1e6b5b4c3))

## [2.6.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.6.1...grid-angular-2.6.2) (2026-10-22)


### Bug Fixes

* **grid/editing/undo-redo:** resolve undo/redo actions by row id ([#526](https://github.com/OysteinAmundsen/toolbox/issues/526)) ([#529](https://github.com/OysteinAmundsen/toolbox/issues/529)) ([e383edb](https://github.com/OysteinAmundsen/toolbox/commit/e383edb89768783e4c6192566dc1776dfc44c862))
* **grouping-rows/master-detail:** release loading state and emit load-error events when getChildRows fails ([#531](https://github.com/OysteinAmundsen/toolbox/issues/531)) ([#533](https://github.com/OysteinAmundsen/toolbox/issues/533)) ([b0bb93b](https://github.com/OysteinAmundsen/toolbox/commit/b0bb93bd5ab6878fda986434db4abe89a2bd2334))
* **grouping-rows:** fetch ServerSide group rows for defaultExpanded/expandAll()/expand() ([#534](https://github.com/OysteinAmundsen/toolbox/issues/534)) ([#537](https://github.com/OysteinAmundsen/toolbox/issues/537)) ([c6d465b](https://github.com/OysteinAmundsen/toolbox/commit/c6d465b5d19a6d3bdd459f01be7f84517a539d39))

## [2.6.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.6.0...grid-angular-2.6.1) (2026-09-30)


### Bug Fixes

* **editing:** ignore modified Space when toggling boolean cells ([#490](https://github.com/OysteinAmundsen/toolbox/issues/490)) ([#498](https://github.com/OysteinAmundsen/toolbox/issues/498)) ([78acbb9](https://github.com/OysteinAmundsen/toolbox/commit/78acbb981dbfcd20bb71df854613391e2ad22d68))
* **grid-angular/grid-react/grid-vue:** delegate selectAll to SelectionPlugin and resolve array modes ([#489](https://github.com/OysteinAmundsen/toolbox/issues/489)) ([#497](https://github.com/OysteinAmundsen/toolbox/issues/497)) ([8d41b8c](https://github.com/OysteinAmundsen/toolbox/commit/8d41b8c697db04266da93f60c00776e0b627241c))


### Enhancements

* **grid:** Ctrl/Cmd+Up/Down jumps to first/last row, reusing Ctrl+Home/End logic ([#493](https://github.com/OysteinAmundsen/toolbox/issues/493)) ([#501](https://github.com/OysteinAmundsen/toolbox/issues/501)) ([68cc1ac](https://github.com/OysteinAmundsen/toolbox/commit/68cc1acb72eef03e109e46231cb5ea74ea966245))

## [2.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.5.0...grid-angular-2.6.0) (2026-09-09)


### Features

* **grid:** allow any column property in typeDefaults ([#476](https://github.com/OysteinAmundsen/toolbox/issues/476)) ([96057a0](https://github.com/OysteinAmundsen/toolbox/commit/96057a0922b937f3d985003eeef29e05bf3cc874))

## [2.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.4.1...grid-angular-2.5.0) (2026-09-03)


### Features

* **grid-react/grid-vue/grid-angular:** close adapter API parity gaps ([#473](https://github.com/OysteinAmundsen/toolbox/issues/473)) ([cfcfac7](https://github.com/OysteinAmundsen/toolbox/commit/cfcfac76ba5df524ed7dc77bed27545416f20d14))

## [2.4.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.4.0...grid-angular-2.4.1) (2026-08-19)


### Bug Fixes

* **grid-angular:** keep CVA editor display value after its own commit ([#453](https://github.com/OysteinAmundsen/toolbox/issues/453))([#454](https://github.com/OysteinAmundsen/toolbox/issues/454)) ([4787c95](https://github.com/OysteinAmundsen/toolbox/commit/4787c9542de5ea1b1011ec561cea7ec5ecabb3b3))

## [2.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.3.0...grid-angular-2.4.0) (2026-08-07)


### Features

* **grid:** add locale/t() i18n mechanism for built-in plugin UI ([4992d2c](https://github.com/OysteinAmundsen/toolbox/commit/4992d2c5f3bb151c4d4e86e7317e87c808353166))


### Bug Fixes

* **grid:** sanitize all renderer output and neutralise CSV/clipboard formula injection ([47fe586](https://github.com/OysteinAmundsen/toolbox/commit/47fe586f5aa5c898d13f7677337c455eb9cc2b4b))

## [2.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.2.0...grid-angular-2.3.0) (2026-07-27)


### Features

* **adapters:** surface baselines-captured in all adapters, add React/Vue event drift guards, deprecate phantom tree-load events ([e8a2be2](https://github.com/OysteinAmundsen/toolbox/commit/e8a2be2bd83a671be00c883d99b7a9fbeaba4ba2))
* **grid-angular:** surface tree lazy-load events on GridTreeDirective ([0fbe357](https://github.com/OysteinAmundsen/toolbox/commit/0fbe357094af1ec29cb2174023282aa646d005e9))
* **tree:** implement async lazy child loading via loadChildren ([50bff2d](https://github.com/OysteinAmundsen/toolbox/commit/50bff2d08f9425285504bb713611690013c49f41))


### Bug Fixes

* **grid:** sanitize loading/master-detail renderer HTML, fix resize disposal leaks, remove dead helpers ([712fc3a](https://github.com/OysteinAmundsen/toolbox/commit/712fc3a2a8c2806f5bde6cc1af83c2ee5f1a6f92))

## [2.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.1.0...grid-angular-2.2.0) (2026-07-21)


### Features

* **grid:** support nested dotted-path field access ([#438](https://github.com/OysteinAmundsen/toolbox/issues/438)) ([#439](https://github.com/OysteinAmundsen/toolbox/issues/439)) ([21a0a58](https://github.com/OysteinAmundsen/toolbox/commit/21a0a58572bfd3511496cd3d6ca2dc07532c1a15))


### Bug Fixes

* **adapters:** support optional tool panel title ([#430](https://github.com/OysteinAmundsen/toolbox/issues/430) follow-up) ([8c7c7ed](https://github.com/OysteinAmundsen/toolbox/commit/8c7c7ed8cf2a925dadfd5545a8f35a3de1072a21))
* **grid-angular:** enable OXC legacy decorators for vitest ([bc29434](https://github.com/OysteinAmundsen/toolbox/commit/bc29434f1bc24141d03a2dcc46c8863c21e1f0fe))

## [2.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.0.0...grid-angular-2.1.0) (2026-07-20)


### Features

* **grid:** implement smart row diffing for efficient updates across Angular, React, and Vue adapters ([#432](https://github.com/OysteinAmundsen/toolbox/issues/432)) ([db48de7](https://github.com/OysteinAmundsen/toolbox/commit/db48de7aa50076e4ad5475e2c4090213346df944))

## [2.0.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.9.1...grid-angular-2.0.0) (2026-07-14)

### ⚠ BREAKING CHANGES

- **grid-react:** remove v1.x deprecations ([#411](https://github.com/OysteinAmundsen/toolbox/issues/411))
- **grid-angular:** deprecated per-feature `Grid` inputs/outputs (e.g. [selection], [editing], (cellCommit), (selectionChange), …) are removed; bind the corresponding per-feature directive instead. Feature-owned exports (GridToolPanel, GridHeaderContent, GridToolbarContent, GridResponsiveCard, GridDetailView, editing editors/forms, base-filter-panel) are no longer re-exported from the package root and must be imported from their `@toolbox-web/grid-angular/features/*` secondary entry. Requires `@toolbox-web/grid` v3.
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400))

### Features

- **grid-angular:** remove v1.x deprecations ([#402](https://github.com/OysteinAmundsen/toolbox/issues/402)) ([8fb1a20](https://github.com/OysteinAmundsen/toolbox/commit/8fb1a2086177975675092bb7487618c50e87eaa7)), closes [#260](https://github.com/OysteinAmundsen/toolbox/issues/260)
- **grid-react:** remove v1.x deprecations ([#411](https://github.com/OysteinAmundsen/toolbox/issues/411)) ([c89ac69](https://github.com/OysteinAmundsen/toolbox/commit/c89ac696a30319792ae8fc84dab51f089884fe2b)), closes [#261](https://github.com/OysteinAmundsen/toolbox/issues/261)
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400)) ([c6fafe7](https://github.com/OysteinAmundsen/toolbox/commit/c6fafe73d4450c7aa57a58869da3b369e709bd43))
- **grid:** move column shorthand parser into core, wire into light-DOM config ([#276](https://github.com/OysteinAmundsen/toolbox/issues/276)) ([#414](https://github.com/OysteinAmundsen/toolbox/issues/414)) ([333233a](https://github.com/OysteinAmundsen/toolbox/commit/333233aa6839d95a4339fc8767099d91e9414bad))
- **grid:** support declarative tbw-grid-type light-dom typeDefaults ([#275](https://github.com/OysteinAmundsen/toolbox/issues/275)) ([a13d7cb](https://github.com/OysteinAmundsen/toolbox/commit/a13d7cb22fa9cdef94d6375b3431b39befbc3c10))
- **clipboard:** add per-column onPaste guard/transform and 'paste' edit source ([47d0acf](https://github.com/OysteinAmundsen/toolbox/commit/47d0acf064851b1fdd4be8bfe1567ca08c88d45d))

### Bug Fixes

- **grid-angular:** link-grid-dist must repoint adapter-local node_modules to dist so ng-packagr resolves fresh grid types ([ca375ac](https://github.com/OysteinAmundsen/toolbox/commit/ca375ac5db430d51a3cbfd0b3d6348b26543f5ae))

## [2.0.0-rc.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.0.0-rc.0...grid-angular-2.0.0-rc.1) (2026-07-13)

### Features

- **clipboard:** add per-column onPaste guard/transform and 'paste' edit source ([47d0acf](https://github.com/OysteinAmundsen/toolbox/commit/47d0acf064851b1fdd4be8bfe1567ca08c88d45d))

### Bug Fixes

- **grid-angular:** link-grid-dist must repoint adapter-local node_modules to dist so ng-packagr resolves fresh grid types ([ca375ac](https://github.com/OysteinAmundsen/toolbox/commit/ca375ac5db430d51a3cbfd0b3d6348b26543f5ae))

## [2.0.0-rc.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.0.0-beta.1...grid-angular-2.0.0-rc.0) (2026-07-13)

### Miscellaneous

- **adapters:** bootstrap rc line ([fceba7a](https://github.com/OysteinAmundsen/toolbox/commit/fceba7ac39fa9224a146bd5e817160fa9595c8bd))

## [2.0.0-beta.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-2.0.0-beta...grid-angular-2.0.0-beta.1) (2026-07-08)

### Features

- **grid:** move column shorthand parser into core, wire into light-DOM config ([#276](https://github.com/OysteinAmundsen/toolbox/issues/276)) ([#414](https://github.com/OysteinAmundsen/toolbox/issues/414)) ([333233a](https://github.com/OysteinAmundsen/toolbox/commit/333233aa6839d95a4339fc8767099d91e9414bad))
- **grid:** support declarative tbw-grid-type light-dom typeDefaults ([#275](https://github.com/OysteinAmundsen/toolbox/issues/275)) ([a13d7cb](https://github.com/OysteinAmundsen/toolbox/commit/a13d7cb22fa9cdef94d6375b3431b39befbc3c10))

## [2.0.0-beta](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.9.1...grid-angular-2.0.0-beta) (2026-07-06)

### ⚠ BREAKING CHANGES

- **grid-react:** remove v1.x deprecations ([#411](https://github.com/OysteinAmundsen/toolbox/issues/411))
- **grid-angular:** deprecated per-feature `Grid` inputs/outputs (e.g. [selection], [editing], (cellCommit), (selectionChange), …) are removed; bind the corresponding per-feature directive instead. Feature-owned exports (GridToolPanel, GridHeaderContent, GridToolbarContent, GridResponsiveCard, GridDetailView, editing editors/forms, base-filter-panel) are no longer re-exported from the package root and must be imported from their `@toolbox-web/grid-angular/features/*` secondary entry. Requires `@toolbox-web/grid` v3.
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400))

### Features

- **grid-angular:** remove v1.x deprecations ([#402](https://github.com/OysteinAmundsen/toolbox/issues/402)) ([8fb1a20](https://github.com/OysteinAmundsen/toolbox/commit/8fb1a2086177975675092bb7487618c50e87eaa7)), closes [#260](https://github.com/OysteinAmundsen/toolbox/issues/260)
- **grid-react:** remove v1.x deprecations ([#411](https://github.com/OysteinAmundsen/toolbox/issues/411)) ([c89ac69](https://github.com/OysteinAmundsen/toolbox/commit/c89ac696a30319792ae8fc84dab51f089884fe2b)), closes [#261](https://github.com/OysteinAmundsen/toolbox/issues/261)
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400)) ([c6fafe7](https://github.com/OysteinAmundsen/toolbox/commit/c6fafe73d4450c7aa57a58869da3b369e709bd43))

## [1.9.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.9.0...grid-angular-1.9.1) (2026-06-19)

### Bug Fixes

- **grid-angular:** bridge component-class renderers in gridConfig.features ([3df3fa6](https://github.com/OysteinAmundsen/toolbox/commit/3df3fa6391216a07a9dd8d6f160b18719667de92))

## [1.9.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.8.1...grid-angular-1.9.0) (2026-06-09)

### Features

- **grid:** add columnInference 'merge' mode to overlay provided columns onto inferred set ([#388](https://github.com/OysteinAmundsen/toolbox/issues/388)) ([1fe2929](https://github.com/OysteinAmundsen/toolbox/commit/1fe292928ffad5c1372510ef1d63c17266e1b741))

## [1.8.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.8.0...grid-angular-1.8.1) (2026-06-07)

### Bug Fixes

- **grid/grid-angular:** honor activeTag in createGrid/queryGrid and Angular host/shell directives ([#382](https://github.com/OysteinAmundsen/toolbox/issues/382)) ([#383](https://github.com/OysteinAmundsen/toolbox/issues/383)) ([52fa3cf](https://github.com/OysteinAmundsen/toolbox/commit/52fa3cf3ca1783c4dfb04737f40d46dee11e4f50))

## [1.8.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.7.1...grid-angular-1.8.0) (2026-06-03)

### Features

- **adapters:** add opt-in shell feature side-effect imports for v3 ([566d717](https://github.com/OysteinAmundsen/toolbox/commit/566d717ed13d711217f7158a027c2da9dcf6cc00))

## [1.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.7.0...grid-angular-1.7.1) (2026-05-28)

### Bug Fixes

- **grid-angular:** bridge component classes for masterDetail.detailRenderer, responsive.cardRenderer, plugin-level filtering.filterPanelRenderer; export canonical MasterDetailConfig/ResponsivePluginConfig/FilterConfig ([23081ff](https://github.com/OysteinAmundsen/toolbox/commit/23081ff972c98e50ae14da4e086e27830d0080cb))
- **grid-angular:** rename framework-prefixed widening types to canonical names, deprecate Angular* aliases ([4a961b8](https://github.com/OysteinAmundsen/toolbox/commit/4a961b88439afcfe6c2949be27f7c8541b77eb4b))
- **grid-angular:** widen pinnedRows config types to allow framework-native renderers ([be3f5bc](https://github.com/OysteinAmundsen/toolbox/commit/be3f5bc9ee5773dbccb5e443ff7c943376eddc52))

## [1.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.6.0...grid-angular-1.7.0) (2026-05-24)

### Features

- **adapters:** add framework-native typing for grouping renderers (closes [#353](https://github.com/OysteinAmundsen/toolbox/issues/353)) ([#357](https://github.com/OysteinAmundsen/toolbox/issues/357)) ([74f002a](https://github.com/OysteinAmundsen/toolbox/commit/74f002a46312d6dd6d9ce20b96b5fcece3ee46e5))
- **adapters:** cache pinned-rows slot host elements; document framework usage (closes [#354](https://github.com/OysteinAmundsen/toolbox/issues/354)) ([#358](https://github.com/OysteinAmundsen/toolbox/issues/358)) ([ef61827](https://github.com/OysteinAmundsen/toolbox/commit/ef6182712b7bba135db4c35c45cc7c35fbdbb699))
- **grid-react,grid-vue,grid-angular:** adapter wrappers for shell-content APIs ([#355](https://github.com/OysteinAmundsen/toolbox/issues/355)) ([2baf8fa](https://github.com/OysteinAmundsen/toolbox/commit/2baf8fa086f9ff8521b3c8d43ed037bab0c531bb))
- **grid:** add public 'render' event fired after every render-scheduler flush ([#345](https://github.com/OysteinAmundsen/toolbox/issues/345)) ([c7c8693](https://github.com/OysteinAmundsen/toolbox/commit/c7c8693112cb678c42b0c2e74d806458a5ad812c))

## [1.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.5.1...grid-angular-1.6.0) (2026-05-19)

### Features

- **grid/adapters:** add sticky-rows wrappers for angular/react/vue and missing row-drag-drop entry for react ([74e9fa7](https://github.com/OysteinAmundsen/toolbox/commit/74e9fa749df798a154e03005dd286462a7f591fc))
- **grid:** auto-suffix tag for multi-version coexistence ([#339](https://github.com/OysteinAmundsen/toolbox/issues/339)) ([#342](https://github.com/OysteinAmundsen/toolbox/issues/342)) ([5585171](https://github.com/OysteinAmundsen/toolbox/commit/558517172444bb7eaaaeac3ca18b5519a4ad79dd))

## [1.5.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.5.0...grid-angular-1.5.1) (2026-05-15)

### Bug Fixes

- **grid-react:** batch portal teardown to silence flushSync warnings ([#330](https://github.com/OysteinAmundsen/toolbox/issues/330)) ([#333](https://github.com/OysteinAmundsen/toolbox/issues/333)) ([b6b586a](https://github.com/OysteinAmundsen/toolbox/commit/b6b586a227ba39f111edc2a930cda94233046c2a))

## [1.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.4.1...grid-angular-1.5.0) (2026-05-13)

### Features

- **grid:** add emptyRenderer config for no-rows / error overlay ([#321](https://github.com/OysteinAmundsen/toolbox/issues/321)) ([#322](https://github.com/OysteinAmundsen/toolbox/issues/322)) ([63118e3](https://github.com/OysteinAmundsen/toolbox/commit/63118e308557bdbedb083b0c1bb20a279782217b))

## [1.4.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.4.0...grid-angular-1.4.1) (2026-05-10)

### Bug Fixes

- **grid,grid-react,grid-angular:** honor gridConfig.features in dedup and template bridges ([45983a3](https://github.com/OysteinAmundsen/toolbox/commit/45983a3d0ca4957b7011a25c63bddadd001ed4fc))

## [1.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.3.1...grid-angular-1.4.0) (2026-05-02)

### Features

- **adapters:** add 10 missing grid events to vue & angular + drift guard ([c524fbf](https://github.com/OysteinAmundsen/toolbox/commit/c524fbf809bbdd1450e38bd165ff40eb30a643de))
- **grid-angular:** bring angular adapter to surface-area parity with react/vue ([96de757](https://github.com/OysteinAmundsen/toolbox/commit/96de75740411249553026085ef303008d4a6d50f))
- **grid/pinned-rows:** unified slots[] API (issue [#255](https://github.com/OysteinAmundsen/toolbox/issues/255)) ([#257](https://github.com/OysteinAmundsen/toolbox/issues/257)) ([8a84f0d](https://github.com/OysteinAmundsen/toolbox/commit/8a84f0dc27c64a68645a72ee6c1cda8ce59a6929))

### Bug Fixes

- **grid-angular,grid-react:** repair typedoc paths and React column-shorthand types ([3d22efe](https://github.com/OysteinAmundsen/toolbox/commit/3d22efe70566be8eb5ff48aa5b05e33cdca59aad))
- **grid-angular:** restore GridAdapter value import in spec (CI ReferenceError) ([76c4e0f](https://github.com/OysteinAmundsen/toolbox/commit/76c4e0fb28beb494fa84fe08e1bb330c2054c007))
- **grid:** register column-visibility event; restore adapter props ([30dd280](https://github.com/OysteinAmundsen/toolbox/commit/30dd280ed8a0153eab030969d9a57ca6b681ccd5))

## [1.3.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.3.0...grid-angular-1.3.1) (2026-04-29)

### Bug Fixes

- **grid,grid-react,grid-vue,grid-angular:** release renderers and flush editors on cell teardown ([#250](https://github.com/OysteinAmundsen/toolbox/issues/250)) ([3121b5f](https://github.com/OysteinAmundsen/toolbox/commit/3121b5f091663514692b53bc59863836637915bb))

## [1.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.2.0...grid-angular-1.3.0) (2026-04-25)

### Features

- **grid:** AbortSignal cancellation for ServerSide getRows + Angular fromObservable bridge ([#244](https://github.com/OysteinAmundsen/toolbox/issues/244)) ([d3a861a](https://github.com/OysteinAmundsen/toolbox/commit/d3a861a46cb81e65d1d311850cdd63f6b6d91512))
- **grid:** RowDragDropPlugin — drag rows within and across grids ([#225](https://github.com/OysteinAmundsen/toolbox/issues/225)) ([#246](https://github.com/OysteinAmundsen/toolbox/issues/246)) ([4a22beb](https://github.com/OysteinAmundsen/toolbox/commit/4a22bebfcad0d26df2302290b73761b090f429d7))

## [1.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.1.0...grid-angular-1.2.0) (2026-04-22)

### Features

- **grid-vue:** column shorthand + columnDefaults + plugin dep validation; add adapter-conformance ([#237](https://github.com/OysteinAmundsen/toolbox/issues/237)) ([1f84ecc](https://github.com/OysteinAmundsen/toolbox/commit/1f84ecc5240f3d33cf78c70600d3cc465fcf9bf4))

## [1.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.0.1...grid-angular-1.1.0) (2026-04-20)

### Features

- **grid:** expose tbw-scroll CustomEvent for scroll-driven consumer use cases ([#234](https://github.com/OysteinAmundsen/toolbox/issues/234)) ([259171e](https://github.com/OysteinAmundsen/toolbox/commit/259171ed2e0f1735f4d277f6ad223987ee616390))

### Bug Fixes

- **grid-angular:** close overlay editors on grid scroll ([4f5cebc](https://github.com/OysteinAmundsen/toolbox/commit/4f5cebc7dbc94b2251621379f84e8f33c6f34b6a))

## [1.0.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-1.0.0...grid-angular-1.0.1) (2026-04-17)

### Bug Fixes

- **grid-angular:** guard injectGrid against destroyed components and missing ready() ([45c013c](https://github.com/OysteinAmundsen/toolbox/commit/45c013c6494a9b1df32c9f46295bb0a5b9388be5))

## [1.0.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.19.4...grid-angular-1.0.0) (2026-04-16)

### ⚠ BREAKING CHANGES

- Remove ~106 deprecated APIs across grid core and all framework adapters.

### Features

- remove deprecated APIs for v2 ([#186](https://github.com/OysteinAmundsen/toolbox/issues/186)) ([c1b4a95](https://github.com/OysteinAmundsen/toolbox/commit/c1b4a95fbf74950d168ea0df706d31d0d813c930))

## [0.19.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.19.3...grid-angular-0.19.4) (2026-04-15)

### Bug Fixes

- **grid,grid-angular:** tooltip anchor guard and overlay editor init ([4c71a0a](https://github.com/OysteinAmundsen/toolbox/commit/4c71a0ae7d62923b26ad2394ee829acaf2600c88))
- **grid,grid-react:** thread gridEl for multi-grid portal resolution ([f18e397](https://github.com/OysteinAmundsen/toolbox/commit/f18e3975ccd22336bf65cbb44710dabe8781fe53))

## [0.19.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.19.2...grid-angular-0.19.3) (2026-03-29)

### Bug Fixes

- **grid-angular:** defer isReady until plugin is attached in injectGrid* functions ([7ad3b6d](https://github.com/OysteinAmundsen/toolbox/commit/7ad3b6d7bb37e4212ea224596c6736e595c3ba9d))
- **grid-angular:** re-export feature type anchors to preserve FeatureConfig augmentation ([8d47822](https://github.com/OysteinAmundsen/toolbox/commit/8d4782291fd2475611160713e2d5d39ae391a358))

### Enhancements

- **grid-angular,grid-react,grid-vue:** add optional selector parameter to inject/use functions for multi-grid support ([c8e377d](https://github.com/OysteinAmundsen/toolbox/commit/c8e377d7c2af48ab865d77db97e873739bd46451))

## [0.19.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.19.1...grid-angular-0.19.2) (2026-03-26)

### Bug Fixes

- **grid,grid-angular:** release editor components before re-render to prevent overlay leaks ([a7b1315](https://github.com/OysteinAmundsen/toolbox/commit/a7b1315d4342d573c158eb2e97b63c89a3e22b8f))

## [0.19.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.19.0...grid-angular-0.19.1) (2026-03-26)

### Bug Fixes

- **grid-react,grid-vue:** forward options parameter in filtering proxy methods ([1f2a35f](https://github.com/OysteinAmundsen/toolbox/commit/1f2a35f1110e36216fbdf601377d8c9833b67bee))

## [0.19.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.18.4...grid-angular-0.19.0) (2026-03-26)

### Features

- **grid:** add TooltipPlugin with popover-based overflow tooltips ([61fc11c](https://github.com/OysteinAmundsen/toolbox/commit/61fc11c1b755b8eabbd019e37901e2a84ee8bf8a))

## [0.18.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.18.3...grid-angular-0.18.4) (2026-03-25)

### Enhancements

- **grid:** add filtering UX helpers — stale detection, set helpers, data ranges, blank toggle ([#166](https://github.com/OysteinAmundsen/toolbox/issues/166), [#167](https://github.com/OysteinAmundsen/toolbox/issues/167), [#168](https://github.com/OysteinAmundsen/toolbox/issues/168), [#169](https://github.com/OysteinAmundsen/toolbox/issues/169)) ([b5452a8](https://github.com/OysteinAmundsen/toolbox/commit/b5452a8d04eb73caa96216004c1e50ae7c155309))

## [0.18.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.18.2...grid-angular-0.18.3) (2026-03-19)

### Bug Fixes

- **grid-angular:** use stable container wrapper for template editors ([a511f24](https://github.com/OysteinAmundsen/toolbox/commit/a511f246b0409427f78432481e2d169ce5b5a159))
- **grid:** rectify variable row height and editor non-primitive handling ([66b780d](https://github.com/OysteinAmundsen/toolbox/commit/66b780d4c48e041f389d5171c7ba840ebfeccf2c))

## [0.18.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.18.1...grid-angular-0.18.2) (2026-03-16)

### Enhancements

- **grid,grid-react,grid-vue,grid-angular:** allow columnGroups and per-group renderer in plugin config ([91960a9](https://github.com/OysteinAmundsen/toolbox/commit/91960a9ae1c5920abcc5ceed30f3c5f94a19ca3e))

## [0.18.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.18.0...grid-angular-0.18.1) (2026-03-15)

### Enhancements

- **grid-angular:** migrate addEventListener to .on() API ([0592112](https://github.com/OysteinAmundsen/toolbox/commit/059211291721f450ba51c4a9bd8699297cc0866b))
- **grid-react:** migrate addEventListener to .on() API ([24ff2b2](https://github.com/OysteinAmundsen/toolbox/commit/24ff2b21dad39cc03f648e8365be5c4634190b6e))

## [0.18.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.17.0...grid-angular-0.18.0) (2026-03-14)

### Features

- **grid-angular,grid-react,grid-vue:** bridge all custom renderer callbacks ([4c01a08](https://github.com/OysteinAmundsen/toolbox/commit/4c01a0877a55a0fe26ae48a7b9c433ff728a82bb))

## [0.17.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.16.2...grid-angular-0.17.0) (2026-03-12)

### Features

- **grid:** add declarative features API for plugin configuration ([94fa3b4](https://github.com/OysteinAmundsen/toolbox/commit/94fa3b4fcfafb80f562d3458f369bfe9c5763b17))

### Bug Fixes

- **grid:** resolve adapter test aliases to source instead of dist ([deefc10](https://github.com/OysteinAmundsen/toolbox/commit/deefc1064d7f14364fc71b87682668fec047b236))

## [0.16.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.16.1...grid-angular-0.16.2) (2026-03-11)

### Bug Fixes

- **grid-angular:** use getPluginByName in adapter features ([acfb512](https://github.com/OysteinAmundsen/toolbox/commit/acfb5128d324ef9abed16902d609d25da99df0cb))
- **grid-react:** use getPluginByName in adapter features ([69d00bf](https://github.com/OysteinAmundsen/toolbox/commit/69d00bf7399e0b30f6fc5c54986482d9bc2ab52f))
- **grid-vue:** use getPluginByName in adapter features and composable ([f51808b](https://github.com/OysteinAmundsen/toolbox/commit/f51808bc9aa8b021cb30c07b675c7475c3e714f5))
- **grid:** recommend getPluginByName over getPlugin in docs and examples ([042b58b](https://github.com/OysteinAmundsen/toolbox/commit/042b58b2e429dc9cb7f4f278cbdd206d72b30ca3))

## [0.16.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.16.0...grid-angular-0.16.1) (2026-03-03)

### Bug Fixes

- **grid:** revert cell value on Escape in grid editing mode ([ce1fc3c](https://github.com/OysteinAmundsen/toolbox/commit/ce1fc3c6ba35f5afe4984aa45667943e82a639fb))

## [0.16.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.15.0...grid-angular-0.16.0) (2026-02-27)

### Features

- **grid:** add transaction API to UndoRedoPlugin for compound undo/redo ([b9d4132](https://github.com/OysteinAmundsen/toolbox/commit/b9d41326344969f8ba27542685833da5af8b5694))

### Bug Fixes

- **grid-angular:** allow null commits from Angular editors ([f549238](https://github.com/OysteinAmundsen/toolbox/commit/f54923819bf5f4c849ec7fd8aa376ac718be70e5))
- **grid, grid-angular:** preserve focus on undo/redo and notify editors of external value changes ([596442a](https://github.com/OysteinAmundsen/toolbox/commit/596442ad2e7a137c2e6c6e35dbfa274ff372c80a))

## [0.15.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.14.3...grid-angular-0.15.0) (2026-02-25)

### Features

- **grid:** add external focus container registry and focusTrap option ([66cb973](https://github.com/OysteinAmundsen/toolbox/commit/66cb9732d8450a864bac570f9baa833aeff3f342))
- **grid:** make getPluginByName type-safe and preferred plugin access method ([a69afef](https://github.com/OysteinAmundsen/toolbox/commit/a69afef45c5ccdf976e5d4c3286bd36f7d402cc4))

### Bug Fixes

- **grid,grid-angular:** stabilize overlay editor lifecycle during resize-triggered re-renders ([e1da999](https://github.com/OysteinAmundsen/toolbox/commit/e1da99942d0d5b9b72e5bbabea58200db1e3e97d))

## [0.14.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.14.2...grid-angular-0.14.3) (2026-02-24)

### Bug Fixes

- **grid,grid-angular:** flush managed editors before clearing edit state ([#142](https://github.com/OysteinAmundsen/toolbox/issues/142)) ([52b74e6](https://github.com/OysteinAmundsen/toolbox/commit/52b74e6700a28b95c108de2b9e2949a048eba06e))

## [0.14.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.14.1...grid-angular-0.14.2) (2026-02-22)

### Bug Fixes

- **grid,grid-angular,grid-react,grid-vue:** add typesVersions for Jest/CommonJS type resolution ([#137](https://github.com/OysteinAmundsen/toolbox/issues/137)) ([cfdf327](https://github.com/OysteinAmundsen/toolbox/commit/cfdf3271916225926d27842569c0dbfdb0fb986c))

## [0.14.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.14.0...grid-angular-0.14.1) (2026-02-21)

### Bug Fixes

- **grid:** plug memory leaks in framework adapter lifecycle ([0612c88](https://github.com/OysteinAmundsen/toolbox/commit/0612c8820441fd73caf725cff75dd68422eceedf))

## [0.14.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.13.3...grid-angular-0.14.0) (2026-02-20)

### Features

- **grid, grid-angular, grid-react, grid-vue:** add getSelectedRows() to SelectionPlugin ([a0bb977](https://github.com/OysteinAmundsen/toolbox/commit/a0bb977f5e623149dc6a1b5a8f71aeeccc6466e5))

### Bug Fixes

- **grid-angular:** use stable container for renderer rootNodes ([9e23de3](https://github.com/OysteinAmundsen/toolbox/commit/9e23de306df39ff2c29190d843a2302033cb0c02))

## [0.13.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.13.2...grid-angular-0.13.3) (2026-02-20)

### Bug Fixes

- **grid:** harden EditingPlugin row resolution against stale indices ([0208b15](https://github.com/OysteinAmundsen/toolbox/commit/0208b158278874d3ffee1d80e1152682130a6fc1))

## [0.13.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.13.1...grid-angular-0.13.2) (2026-02-18)

### Bug Fixes

- **grid:** add missing await for async method ([f2f790f](https://github.com/OysteinAmundsen/toolbox/commit/f2f790f490e07f1a1a6056b0863bac6fa9b94e4d))

## [0.13.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.13.0...grid-angular-0.13.1) (2026-02-16)

### Bug Fixes

- **grid-angular:** handle ng-container comment nodes and live hasFormGroups ([24e503c](https://github.com/OysteinAmundsen/toolbox/commit/24e503cbd5895f66e890199b4112041b497bf1c4))
- **grid:** check onBeforeEditClose for Escape in grid edit mode ([846ac39](https://github.com/OysteinAmundsen/toolbox/commit/846ac39b340e2e036ccec0de5b84019725b5def7))
- **grid:** prevent editor memory leak via releaseCell lifecycle hook ([00d2ef5](https://github.com/OysteinAmundsen/toolbox/commit/00d2ef5a1803a5329713a728f031a466c9d7d824))

### Enhancements

- **grid-angular:** add over-bottom-left overlay position, rename over-left to over-top-left ([d2ef2f4](https://github.com/OysteinAmundsen/toolbox/commit/d2ef2f41a4debbe40c87d2ce3e366feaae438bbd))

## [0.13.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.12.1...grid-angular-0.13.0) (2026-02-15)

### Features

- **grid-angular:** ([#129](https://github.com/OysteinAmundsen/toolbox/issues/129)) add BaseFilterPanel, BaseGridEditorCVA, and BaseOverlayEditor base classes ([34d4cf6](https://github.com/OysteinAmundsen/toolbox/commit/34d4cf627184d70d6145a9c8e09f0d497b00199e))
- **grid-angular:** eliminate CUSTOM_ELEMENTS_SCHEMA requirement ([1f097c3](https://github.com/OysteinAmundsen/toolbox/commit/1f097c3c89d977cdad0f210667389c2733a6b391))

### Bug Fixes

- **grid-angular:** handle lazy-rendered grids in selection discovery ([ccb75f6](https://github.com/OysteinAmundsen/toolbox/commit/ccb75f67f04884b6d00fd19d6d091b0149e1cfcc))
- **grid:** fix test failures and update docs to use pinned property ([295a6c8](https://github.com/OysteinAmundsen/toolbox/commit/295a6c8dc0346ff1de700eca81b49732b17a17c0))

### Enhancements

- **grid-angular:** eager grid discovery & reactive undo-redo signals ([3d649af](https://github.com/OysteinAmundsen/toolbox/commit/3d649af1382bf372d4d28ae51b4388459e97fcff))

## [0.12.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.12.0...grid-angular-0.12.1) (2026-02-12)

### Bug Fixes

- **grid-angular:** added sideeffects annotation to package ([95fc4de](https://github.com/OysteinAmundsen/toolbox/commit/95fc4def576fa0df29a8f6c87737502a0ed56a20))

## [0.12.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.11.1...grid-angular-0.12.0) (2026-02-11)

### Features

- **grid-angular:** add signal-based selection API ([58610de](https://github.com/OysteinAmundsen/toolbox/commit/58610de90c6abc8eb753c01a0f32491fa8668122))
- **grid-angular:** bridge filterPanelRenderer in framework adapters ([8142ed9](https://github.com/OysteinAmundsen/toolbox/commit/8142ed932113f49354ece1d7969f9b8957e7300e))

### Enhancements

- **grid-angular:** improve the custom editor lifecycle ([31e0343](https://github.com/OysteinAmundsen/toolbox/commit/31e0343a7f5142f750a5651c8d6d0ef1a35bd719))

## [0.11.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.11.0...grid-angular-0.11.1) (2026-02-09)

### Bug Fixes

- **grid-angular:** propperly intercept and handle angular specific config before handing over to grid ([0f0ba35](https://github.com/OysteinAmundsen/toolbox/commit/0f0ba3521c865a8d88b7e119be3fde43cc2799f3))

### Performance Improvements

- **grid:** optimize scroll rendering and fix master-detail height measurement ([0f5865d](https://github.com/OysteinAmundsen/toolbox/commit/0f5865d0d434f302752061395a2c9c0e03be824f))

## [0.11.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.10.0...grid-angular-0.11.0) (2026-02-07)

### Features

- **grid-angular,grid-react,grid-vue:** add feature-scoped hooks for selection and export ([41a06b6](https://github.com/OysteinAmundsen/toolbox/commit/41a06b66480f1ec4531cf83e681a6b4858dd54b9))
- **grid-angular,grid-react,grid-vue:** add feature-scoped hooks for undoRedo, filtering, print ([ee4f890](https://github.com/OysteinAmundsen/toolbox/commit/ee4f890ec2f55e8fc0bc766d25918a12f2e37d2f))
- **grid-angular,grid-react,grid-vue:** unify type names across framework bridges ([68505cf](https://github.com/OysteinAmundsen/toolbox/commit/68505cfcdb35bdd37ed716da4c276060cd718be4))
- **grid-angular:** add GridLazyForm directive for lazy form binding ([71584bb](https://github.com/OysteinAmundsen/toolbox/commit/71584bbe1cd5578be796af6dbe07c6260f447a12))
- **grid-angular:** enhance FormArray directive for grid editing mode ([8e8e3de](https://github.com/OysteinAmundsen/toolbox/commit/8e8e3dec2501992f7bc7c9359da400e95a5350f9))
- **grid:** implement variable row height virtualization ([#55](https://github.com/OysteinAmundsen/toolbox/issues/55)) ([#119](https://github.com/OysteinAmundsen/toolbox/issues/119)) ([5b4efb7](https://github.com/OysteinAmundsen/toolbox/commit/5b4efb79f064e40ee3ed098805f5c7e655a6fc93))

## [0.10.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.9.1...grid-angular-0.10.0) (2026-02-06)

### Features

- **grid-angular:** add AngularTypeDefault interface and processTypeDefaults support ([431e02d](https://github.com/OysteinAmundsen/toolbox/commit/431e02d5899cb84baf6ad0a6a8527fb452b578c5))
- **grid,grid-angular,grid-react,grid-vue:** add onBeforeEditClose callback for overlay support ([6a83c02](https://github.com/OysteinAmundsen/toolbox/commit/6a83c02a09ab357d6d2d876f8635c4948f8352a7))

### Bug Fixes

- **grid-angular:** return undefined from createEditor when no template exists ([63866eb](https://github.com/OysteinAmundsen/toolbox/commit/63866ebd24e208639fa9aa8474ada04c0a46d3bf))
- **grid-angular:** sync FormArray content changes & pass Space to editors ([963072f](https://github.com/OysteinAmundsen/toolbox/commit/963072f9f29ebf824230fbaa590013c85c91e112))
- **grid:** add missing exports ([6f3086f](https://github.com/OysteinAmundsen/toolbox/commit/6f3086f2e29454d9f61ff5c2bdcf1085f87b9576))

## [0.9.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.9.0...grid-angular-0.9.1) (2026-02-04)

### Bug Fixes

- **grid:** apply typeDefaults to columns at config merge time ([ecb6324](https://github.com/OysteinAmundsen/toolbox/commit/ecb6324280e5c97312726a192505aeb85e5fce7a))

## [0.9.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.8.0...grid-angular-0.9.0) (2026-02-03)

### Features

- **grid-angular:** bridge Angular FormControl validation to grid invalid styling ([cca89ec](https://github.com/OysteinAmundsen/toolbox/commit/cca89ecbef3d68c0fc4fd5c3f2da9870c7e4af70))

## [0.8.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.7.2...grid-angular-0.8.0) (2026-01-30)

### Features

- **grid-react,grid-angular:** add app-wide icon configuration providers ([731837b](https://github.com/OysteinAmundsen/toolbox/commit/731837bd1a308eaf6bb3404b7591042891327965))
- **grid-react,grid-angular:** support for loading ([f883e13](https://github.com/OysteinAmundsen/toolbox/commit/f883e136f8d4167907e706c11fa0d30183e10670))

## [0.7.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.7.1...grid-angular-0.7.2) (2026-01-29)

### Bug Fixes

- **grid-angular:** migrate to ng-packagr with secondary entry points ([5a6f3fb](https://github.com/OysteinAmundsen/toolbox/commit/5a6f3fb4fc6b7a7cb09306526903b33d9528f529))

## [0.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.7.0...grid-angular-0.7.1) (2026-01-29)

### Bug Fixes

- **grid-angular:** add missing multi-sort feature entry to vite builds ([50f9279](https://github.com/OysteinAmundsen/toolbox/commit/50f9279cdad2da51eefedc0ce3794b4fd81e3653))

## [0.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.6.0...grid-angular-0.7.0) (2026-01-28)

### Features

- **grid:** add gridConfig.filterable and gridConfig.selectable toggles ([8876b42](https://github.com/OysteinAmundsen/toolbox/commit/8876b42ea277f14b27dcb6d2e48d1e4e3b8c0315))

### Bug Fixes

- **grid-angular,grid-react:** fix TypeScript errors in typeDefaults editor assignment ([de84ad6](https://github.com/OysteinAmundsen/toolbox/commit/de84ad60938a61b08da725446846b1f922245f34))
- **grid,grid-angular,grid-react:** add sortable config and rename sorting to multiSort ([4522bfc](https://github.com/OysteinAmundsen/toolbox/commit/4522bfc71bebd3907e31932001c2cf19f7e0a257))

## [0.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.5.0...grid-angular-0.6.0) (2026-01-27)

### Features

- **grid-angular:** DX add tree-shakeable feature inputs and event outputs ([757f8de](https://github.com/OysteinAmundsen/toolbox/commit/757f8deafd34387b534914152b248b93da68a0a1))
- **grid-react:** Improving DX for react framework bridge ([#98](https://github.com/OysteinAmundsen/toolbox/issues/98)) ([19ab6ae](https://github.com/OysteinAmundsen/toolbox/commit/19ab6ae0816ae6d199a5b811bc7557a4e946ed05))

## [0.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.4.0...grid-angular-0.5.0) (2026-01-26)

### Features

- **grid-angular:** [#80](https://github.com/OysteinAmundsen/toolbox/issues/80) angular reactive forms integration ([#94](https://github.com/OysteinAmundsen/toolbox/issues/94)) ([487118f](https://github.com/OysteinAmundsen/toolbox/commit/487118fc6fcc4e983cb727a282dca223d9b86fe7))

## [0.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.3.1...grid-angular-0.4.0) (2026-01-22)

### Features

- **grid:** add ResponsivePlugin for card layout mode ([#56](https://github.com/OysteinAmundsen/toolbox/issues/56)) ([#62](https://github.com/OysteinAmundsen/toolbox/issues/62)) ([98d8057](https://github.com/OysteinAmundsen/toolbox/commit/98d8057fffd098ffdc5632603d5f2db03c435a2a))

## [0.3.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.3.0...grid-angular-0.3.1) (2026-01-22)

### Bug Fixes

- **grid-angular:** [#57](https://github.com/OysteinAmundsen/toolbox/issues/57) correct package exports paths ([22460b4](https://github.com/OysteinAmundsen/toolbox/commit/22460b4028f3a7358873694c9a3b416bca508e91))

## [0.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.2.0...grid-angular-0.3.0) (2026-01-21)

### Features

- **grid-angular:** support component classes in column config ([9c0bb3b](https://github.com/OysteinAmundsen/toolbox/commit/9c0bb3b7fce871685ef05e702ca09c93d608bdef))
- **grid:** add type-level default renderers and editors ([b13421d](https://github.com/OysteinAmundsen/toolbox/commit/b13421d8abad014d3e3e486545db6c9ff7126d6e))

## [0.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.1.3...grid-angular-0.2.0) (2026-01-19)

### Features

- **grid:** add cellClass and rowClass callbacks for dynamic styling ([5a5121c](https://github.com/OysteinAmundsen/toolbox/commit/5a5121c3c1cec3666d646c4615d86e17d83c2a57))

## [0.1.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.1.2...grid-angular-0.1.3) (2026-01-16)

### Enhancements

- **grid:** Added inter-plugin dependencies ([05f9f8e](https://github.com/OysteinAmundsen/toolbox/commit/05f9f8e2bc39be8ea9b39debfd09771542d21dbc))

## [0.1.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.1.2...grid-angular-0.1.3) (2026-01-16)

### Enhancements

- **grid:** Added inter-plugin dependencies ([05f9f8e](https://github.com/OysteinAmundsen/toolbox/commit/05f9f8e2bc39be8ea9b39debfd09771542d21dbc))

## [0.1.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.1.1...grid-angular-0.1.2) (2026-01-12)

### Bug Fixes

- **docs:** update README files for grid-angular, grid-react, and grid with new features and sponsorship links ([6b12d8a](https://github.com/OysteinAmundsen/toolbox/commit/6b12d8a01e4da19ff602af6ce896170239c44367))
- **shell:** escape HTML in shell header title to prevent XSS vulnerabilities ([6b12d8a](https://github.com/OysteinAmundsen/toolbox/commit/6b12d8a01e4da19ff602af6ce896170239c44367))

## [0.1.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.1.0...grid-angular-0.1.1) (2026-01-12)

### Bug Fixes

- copy readme to build output ([5326377](https://github.com/OysteinAmundsen/toolbox/commit/532637797790ae346f8ec51051e2e42edd1bfae9))
- resolve lint errors and improve package documentation ([2847835](https://github.com/OysteinAmundsen/toolbox/commit/2847835a3275e5df53a40e1868020d83c7a9406f))

### Enhancements

- **grid-angular:** improved developer ergonomics in creating grids ([2d77f07](https://github.com/OysteinAmundsen/toolbox/commit/2d77f071de68a15d64e5c2b8f80c13a89a13217b))

## [0.1.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.1.0...grid-angular-0.1.1) (2026-01-12)

### Bug Fixes

- copy readme to build output ([5326377](https://github.com/OysteinAmundsen/toolbox/commit/532637797790ae346f8ec51051e2e42edd1bfae9))
- resolve lint errors and improve package documentation ([2847835](https://github.com/OysteinAmundsen/toolbox/commit/2847835a3275e5df53a40e1868020d83c7a9406f))

### Enhancements

- **grid-angular:** improved developer ergonomics in creating grids ([2d77f07](https://github.com/OysteinAmundsen/toolbox/commit/2d77f071de68a15d64e5c2b8f80c13a89a13217b))

## [0.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.1.0...grid-angular-0.2.0) (2025-01-XX)

### Features

- **structural-directives:** renamed `TbwCellView` to `TbwRenderer` and `TbwCellEditor` to `TbwEditor` for cleaner template syntax
- **auto-wiring:** editor components with `commit` and `cancel` outputs are now automatically connected
- **grid-events:** added `(cellCommit)` and `(rowCommit)` event outputs on the `Grid` directive
- **backwards-compat:** old directive names (`TbwCellView`, `TbwCellEditor`) exported as aliases

### Breaking Changes

The directive names have been simplified:

- `*tbwCellView` → `*tbwRenderer`
- `*tbwCellEditor` → `*tbwEditor`

**Migration:** Update your imports and template selectors. The old names are still exported as aliases for backwards compatibility.

```typescript
// Before
import { TbwCellView, TbwCellEditor } from '@toolbox-web/grid-angular';

// After
import { TbwRenderer, TbwEditor } from '@toolbox-web/grid-angular';
```

```html
<!-- Before -->
<app-status *tbwCellView="let value" [value]="value" />
<app-editor *tbwCellEditor="let value" [value]="value" />

<!-- After -->
<app-status *tbwRenderer="let value" [value]="value" />
<app-editor *tbwEditor="let value" [value]="value" />
```

## [0.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-angular-0.0.1...grid-angular-0.1.0) (2026-01-10)

### Features

- added angular support through a separate wrapper package for the grid ([baaa1ee](https://github.com/OysteinAmundsen/toolbox/commit/baaa1ee65cef5531a8af941516d6d812bdd8762e))

## Changelog

All notable changes to `@toolbox-web/grid-angular` will be documented in this file.
