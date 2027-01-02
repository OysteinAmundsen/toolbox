# Changelog

## [2.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.7.0...grid-vue-2.7.1) (2027-01-02)


### Bug Fixes

* **grid-angular/grid-react/grid-vue:** render rows pushed before a copied array is assigned ([#1071](https://github.com/OysteinAmundsen/toolbox/issues/1071)) ([#1082](https://github.com/OysteinAmundsen/toolbox/issues/1082)) ([c13871a](https://github.com/OysteinAmundsen/toolbox/commit/c13871a5962d78d557c08218e7f1fe7b7f1b05f7))
* **grid-react/grid-vue:** keep plugins when feature props receive inline callbacks ([#824](https://github.com/OysteinAmundsen/toolbox/issues/824)) ([#1125](https://github.com/OysteinAmundsen/toolbox/issues/1125)) ([6605af3](https://github.com/OysteinAmundsen/toolbox/commit/6605af38c8ca1cd245e7184dc31f6b4a45b2f2bf))
* **grid-vue:** resolve column slots by element, not by field name ([#837](https://github.com/OysteinAmundsen/toolbox/issues/837)) ([#1051](https://github.com/OysteinAmundsen/toolbox/issues/1051)) ([de1cfc6](https://github.com/OysteinAmundsen/toolbox/commit/de1cfc6d9dec46026b2cdb6e551f85a76a025774))
* **grid-vue:** stop deep-watching rows ([#839](https://github.com/OysteinAmundsen/toolbox/issues/839)) ([#1073](https://github.com/OysteinAmundsen/toolbox/issues/1073)) ([dd64b1b](https://github.com/OysteinAmundsen/toolbox/commit/dd64b1b42a64093ff803c029b8777bf659d5578b))
* **grid:** stop value-only rows syncs from overwriting earlier host rows ([#1080](https://github.com/OysteinAmundsen/toolbox/issues/1080)) ([#1126](https://github.com/OysteinAmundsen/toolbox/issues/1126)) ([a31a2d5](https://github.com/OysteinAmundsen/toolbox/commit/a31a2d5314039ce27d2a780b2c82e639df023203))
* **sticky-rows:** keep stuck rows in sync with data and columns ([#797](https://github.com/OysteinAmundsen/toolbox/issues/797)) ([#1095](https://github.com/OysteinAmundsen/toolbox/issues/1095)) ([e6d27d7](https://github.com/OysteinAmundsen/toolbox/commit/e6d27d798209419a488e14d83d8c62f366fd5ed1))

## [2.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.8...grid-vue-2.7.0) (2026-12-04)


### Features

* **grid-angular/grid-vue:** accept an explicit grid target in feature accessors ([#891](https://github.com/OysteinAmundsen/toolbox/issues/891)) ([#986](https://github.com/OysteinAmundsen/toolbox/issues/986)) ([55071ee](https://github.com/OysteinAmundsen/toolbox/commit/55071ee047c051f4d94b19fe721f0d5161dc1e1d))


### Bug Fixes

* **editing:** name and focus editors that mount after the post-mount microtask ([#950](https://github.com/OysteinAmundsen/toolbox/issues/950)) ([#955](https://github.com/OysteinAmundsen/toolbox/issues/955)) ([012d7df](https://github.com/OysteinAmundsen/toolbox/commit/012d7df6ae46a050a12eeb884b69e2e57f53612a))
* **grid-react/grid-vue:** key GridTypeProvider defaults per grid element ([#957](https://github.com/OysteinAmundsen/toolbox/issues/957)) ([#962](https://github.com/OysteinAmundsen/toolbox/issues/962)) ([ea35048](https://github.com/OysteinAmundsen/toolbox/commit/ea35048cf95b42f043354fba00986bf97a9fc86d))
* **grid-react:** apply columns-prop renderers, GridTypeProvider format and deprecate onRowsChange ([#828](https://github.com/OysteinAmundsen/toolbox/issues/828)) ([#944](https://github.com/OysteinAmundsen/toolbox/issues/944)) ([6cd254a](https://github.com/OysteinAmundsen/toolbox/commit/6cd254a4a473692d1a1476f1d16db29fd1042bee))
* **grid-vue:** accept the EditingConfig object form for the editing prop ([#868](https://github.com/OysteinAmundsen/toolbox/issues/868)) ([#965](https://github.com/OysteinAmundsen/toolbox/issues/965)) ([629224d](https://github.com/OysteinAmundsen/toolbox/commit/629224d48e529b548305b609d34ee0e1d88119f0))
* **grid-vue:** keep host app context for renderers when several TbwGrid are mounted ([#832](https://github.com/OysteinAmundsen/toolbox/issues/832)) ([#947](https://github.com/OysteinAmundsen/toolbox/issues/947)) ([f3c355f](https://github.com/OysteinAmundsen/toolbox/commit/f3c355fb27bacd0d66cbc4888ca5f2a8ff3c362d))
* **grid-vue:** register one shared GridAdapter instead of one per TbwGrid ([#835](https://github.com/OysteinAmundsen/toolbox/issues/835)) ([#971](https://github.com/OysteinAmundsen/toolbox/issues/971)) ([f585dd9](https://github.com/OysteinAmundsen/toolbox/commit/f585dd95f198fe98c7b45ec68c8fe7a9ff25d057))
* **grid-vue:** resolve the grid for composables called in the component that renders TbwGrid ([#834](https://github.com/OysteinAmundsen/toolbox/issues/834)) ([#945](https://github.com/OysteinAmundsen/toolbox/issues/945)) ([99cf9e0](https://github.com/OysteinAmundsen/toolbox/commit/99cf9e0b56a3b8c965c49dd40273b69d62ea0707))

## [2.6.8](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.7...grid-vue-2.6.8) (2026-12-03)


### Bug Fixes

* **grid-vue:** preserve feature plugin identities across re-renders ([#833](https://github.com/OysteinAmundsen/toolbox/issues/833)) ([#906](https://github.com/OysteinAmundsen/toolbox/issues/906)) ([4fc6c35](https://github.com/OysteinAmundsen/toolbox/commit/4fc6c350fb113aa8b1826ddffa4d7c0768919296))
* **grid:** format and infer ISO date-only values correctly ([#737](https://github.com/OysteinAmundsen/toolbox/issues/737)) ([#912](https://github.com/OysteinAmundsen/toolbox/issues/912)) ([fa7ec60](https://github.com/OysteinAmundsen/toolbox/commit/fa7ec608bc5b0d0501d129beb82710d2eb5dc748))

## [2.6.7](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.6...grid-vue-2.6.7) (2026-11-27)


### Bug Fixes

* **grid-angular/grid-react:** clear disabled features ([#684](https://github.com/OysteinAmundsen/toolbox/issues/684)) ([#699](https://github.com/OysteinAmundsen/toolbox/issues/699)) ([44187a9](https://github.com/OysteinAmundsen/toolbox/commit/44187a9813b98781b94801e14c2e178cafa3f3b6))
* **grid-vue:** handle registered custom feature props ([#686](https://github.com/OysteinAmundsen/toolbox/issues/686)) ([#706](https://github.com/OysteinAmundsen/toolbox/issues/706)) ([1c8d555](https://github.com/OysteinAmundsen/toolbox/commit/1c8d55556c0c089628baf4b0f49cfb933cc62e66))

## [2.6.6](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.5...grid-vue-2.6.6) (2026-11-17)


### Bug Fixes

* **grid:** keep omitted light-DOM sortable undefined so column and type defaults apply ([#661](https://github.com/OysteinAmundsen/toolbox/issues/661)) ([0ee4647](https://github.com/OysteinAmundsen/toolbox/commit/0ee4647a0234f9317c451571e8afb67f57aca79f))

## [2.6.5](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.4...grid-vue-2.6.5) (2026-11-16)


### Bug Fixes

* **grid/grid-react/grid-vue:** emit ESM-valid .js specifiers in published .d.ts for node16/nodenext ([#659](https://github.com/OysteinAmundsen/toolbox/issues/659)) ([#660](https://github.com/OysteinAmundsen/toolbox/issues/660)) ([ab17ae9](https://github.com/OysteinAmundsen/toolbox/commit/ab17ae9b7e456d9504b202f861d86706079ae081))

## [2.6.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.3...grid-vue-2.6.4) (2026-10-23)


### Bug Fixes

* **undo-redo/grid-angular/grid-react/grid-vue:** emit undo/redo from programmatic calls and add history-change event ([#563](https://github.com/OysteinAmundsen/toolbox/issues/563)) ([#566](https://github.com/OysteinAmundsen/toolbox/issues/566)) ([1aacb63](https://github.com/OysteinAmundsen/toolbox/commit/1aacb63023c94deef5b160deafcb50e1e6b5b4c3))

## [2.6.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.2...grid-vue-2.6.3) (2026-10-22)


### Bug Fixes

* **grid/editing/undo-redo:** resolve undo/redo actions by row id ([#526](https://github.com/OysteinAmundsen/toolbox/issues/526)) ([#529](https://github.com/OysteinAmundsen/toolbox/issues/529)) ([e383edb](https://github.com/OysteinAmundsen/toolbox/commit/e383edb89768783e4c6192566dc1776dfc44c862))
* **grouping-rows/master-detail:** release loading state and emit load-error events when getChildRows fails ([#531](https://github.com/OysteinAmundsen/toolbox/issues/531)) ([#533](https://github.com/OysteinAmundsen/toolbox/issues/533)) ([b0bb93b](https://github.com/OysteinAmundsen/toolbox/commit/b0bb93bd5ab6878fda986434db4abe89a2bd2334))

## [2.6.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.1...grid-vue-2.6.2) (2026-10-19)


### Bug Fixes

* **grid:** honor loadingRenderer for cell loading ([#515](https://github.com/OysteinAmundsen/toolbox/issues/515)) ([#518](https://github.com/OysteinAmundsen/toolbox/issues/518)) ([6420531](https://github.com/OysteinAmundsen/toolbox/commit/64205315f6da75f3625ddd766e8b567735ad020d))

## [2.6.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.6.0...grid-vue-2.6.1) (2026-09-30)


### Bug Fixes

* **grid-angular/grid-react/grid-vue:** delegate selectAll to SelectionPlugin and resolve array modes ([#489](https://github.com/OysteinAmundsen/toolbox/issues/489)) ([#497](https://github.com/OysteinAmundsen/toolbox/issues/497)) ([8d41b8c](https://github.com/OysteinAmundsen/toolbox/commit/8d41b8c697db04266da93f60c00776e0b627241c))


### Enhancements

* **grid:** Ctrl/Cmd+Up/Down jumps to first/last row, reusing Ctrl+Home/End logic ([#493](https://github.com/OysteinAmundsen/toolbox/issues/493)) ([#501](https://github.com/OysteinAmundsen/toolbox/issues/501)) ([68cc1ac](https://github.com/OysteinAmundsen/toolbox/commit/68cc1acb72eef03e109e46231cb5ea74ea966245))

## [2.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.5.0...grid-vue-2.6.0) (2026-09-09)


### Features

* **grid:** allow any column property in typeDefaults ([#476](https://github.com/OysteinAmundsen/toolbox/issues/476)) ([96057a0](https://github.com/OysteinAmundsen/toolbox/commit/96057a0922b937f3d985003eeef29e05bf3cc874))

## [2.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.4.0...grid-vue-2.5.0) (2026-09-03)


### Features

* **grid-react/grid-vue/grid-angular:** close adapter API parity gaps ([#473](https://github.com/OysteinAmundsen/toolbox/issues/473)) ([cfcfac7](https://github.com/OysteinAmundsen/toolbox/commit/cfcfac76ba5df524ed7dc77bed27545416f20d14))

## [2.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.3.0...grid-vue-2.4.0) (2026-08-07)


### Features

* **grid:** add locale/t() i18n mechanism for built-in plugin UI ([4992d2c](https://github.com/OysteinAmundsen/toolbox/commit/4992d2c5f3bb151c4d4e86e7317e87c808353166))


### Bug Fixes

* **adapters:** register rowDragDrop and stickyRows feature props in React and Vue ([b52c844](https://github.com/OysteinAmundsen/toolbox/commit/b52c8447136d4716073fe9aa11d597e74dddeb36))
* **grid:** sanitize all renderer output and neutralise CSV/clipboard formula injection ([47fe586](https://github.com/OysteinAmundsen/toolbox/commit/47fe586f5aa5c898d13f7677337c455eb9cc2b4b))

## [2.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.2.0...grid-vue-2.3.0) (2026-07-27)


### Features

* **adapters:** surface baselines-captured in all adapters, add React/Vue event drift guards, deprecate phantom tree-load events ([e8a2be2](https://github.com/OysteinAmundsen/toolbox/commit/e8a2be2bd83a671be00c883d99b7a9fbeaba4ba2))
* **tree:** implement async lazy child loading via loadChildren ([50bff2d](https://github.com/OysteinAmundsen/toolbox/commit/50bff2d08f9425285504bb713611690013c49f41))

## [2.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.1.0...grid-vue-2.2.0) (2026-07-21)


### Features

* **grid:** support nested dotted-path field access ([#438](https://github.com/OysteinAmundsen/toolbox/issues/438)) ([#439](https://github.com/OysteinAmundsen/toolbox/issues/439)) ([21a0a58](https://github.com/OysteinAmundsen/toolbox/commit/21a0a58572bfd3511496cd3d6ca2dc07532c1a15))

## [2.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.0.0...grid-vue-2.1.0) (2026-07-20)


### Features

* **grid:** implement smart row diffing for efficient updates across Angular, React, and Vue adapters ([#432](https://github.com/OysteinAmundsen/toolbox/issues/432)) ([db48de7](https://github.com/OysteinAmundsen/toolbox/commit/db48de7aa50076e4ad5475e2c4090213346df944))

## [2.0.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.11.0...grid-vue-2.0.0) (2026-07-14)

### ⚠ BREAKING CHANGES

- **grid-vue:** remove v1.x deprecations ([#262](https://github.com/OysteinAmundsen/toolbox/issues/262)) (#412)
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400))

### Features

- **grid-vue:** remove v1.x deprecations ([#262](https://github.com/OysteinAmundsen/toolbox/issues/262)) ([#412](https://github.com/OysteinAmundsen/toolbox/issues/412)) ([cf17e8f](https://github.com/OysteinAmundsen/toolbox/commit/cf17e8f6a7a9dc4b9dc9a5a9955c43b97ce2ad83))
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400)) ([c6fafe7](https://github.com/OysteinAmundsen/toolbox/commit/c6fafe73d4450c7aa57a58869da3b369e709bd43))
- **grid:** move column shorthand parser into core, wire into light-DOM config ([#276](https://github.com/OysteinAmundsen/toolbox/issues/276)) ([#414](https://github.com/OysteinAmundsen/toolbox/issues/414)) ([333233a](https://github.com/OysteinAmundsen/toolbox/commit/333233aa6839d95a4339fc8767099d91e9414bad))
- **grid:** support declarative tbw-grid-type light-dom typeDefaults ([#275](https://github.com/OysteinAmundsen/toolbox/issues/275)) ([a13d7cb](https://github.com/OysteinAmundsen/toolbox/commit/a13d7cb22fa9cdef94d6375b3431b39befbc3c10))
- **clipboard:** add per-column onPaste guard/transform and 'paste' edit source ([47d0acf](https://github.com/OysteinAmundsen/toolbox/commit/47d0acf064851b1fdd4be8bfe1567ca08c88d45d))

## [2.0.0-rc.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.0.0-rc.0...grid-vue-2.0.0-rc.1) (2026-07-13)

### Features

- **clipboard:** add per-column onPaste guard/transform and 'paste' edit source ([47d0acf](https://github.com/OysteinAmundsen/toolbox/commit/47d0acf064851b1fdd4be8bfe1567ca08c88d45d))

## [2.0.0-rc.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.0.0-beta.1...grid-vue-2.0.0-rc.0) (2026-07-13)

### Miscellaneous

- **adapters:** bootstrap rc line ([fceba7a](https://github.com/OysteinAmundsen/toolbox/commit/fceba7ac39fa9224a146bd5e817160fa9595c8bd))

## [2.0.0-beta.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-2.0.0-beta...grid-vue-2.0.0-beta.1) (2026-07-08)

### Features

- **grid:** move column shorthand parser into core, wire into light-DOM config ([#276](https://github.com/OysteinAmundsen/toolbox/issues/276)) ([#414](https://github.com/OysteinAmundsen/toolbox/issues/414)) ([333233a](https://github.com/OysteinAmundsen/toolbox/commit/333233aa6839d95a4339fc8767099d91e9414bad))
- **grid:** support declarative tbw-grid-type light-dom typeDefaults ([#275](https://github.com/OysteinAmundsen/toolbox/issues/275)) ([a13d7cb](https://github.com/OysteinAmundsen/toolbox/commit/a13d7cb22fa9cdef94d6375b3431b39befbc3c10))

## [2.0.0-beta](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.11.0...grid-vue-2.0.0-beta) (2026-07-06)

### ⚠ BREAKING CHANGES

- **grid-vue:** remove v1.x deprecations ([#262](https://github.com/OysteinAmundsen/toolbox/issues/262)) (#412)
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400))

### Features

- **grid-vue:** remove v1.x deprecations ([#262](https://github.com/OysteinAmundsen/toolbox/issues/262)) ([#412](https://github.com/OysteinAmundsen/toolbox/issues/412)) ([cf17e8f](https://github.com/OysteinAmundsen/toolbox/commit/cf17e8f6a7a9dc4b9dc9a5a9955c43b97ce2ad83))
- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400)) ([c6fafe7](https://github.com/OysteinAmundsen/toolbox/commit/c6fafe73d4450c7aa57a58869da3b369e709bd43))

## [1.11.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.10.0...grid-vue-1.11.0) (2026-06-09)

### Features

- **grid:** add columnInference 'merge' mode to overlay provided columns onto inferred set ([#388](https://github.com/OysteinAmundsen/toolbox/issues/388)) ([1fe2929](https://github.com/OysteinAmundsen/toolbox/commit/1fe292928ffad5c1372510ef1d63c17266e1b741))
- **grid:** declarative column order attribute for initial display ([#391](https://github.com/OysteinAmundsen/toolbox/issues/391)) ([3f47e90](https://github.com/OysteinAmundsen/toolbox/commit/3f47e904bf57ec28891e3611ad7d3e42ded052e9))

## [1.10.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.9.1...grid-vue-1.10.0) (2026-06-03)

### Features

- **adapters:** add opt-in shell feature side-effect imports for v3 ([566d717](https://github.com/OysteinAmundsen/toolbox/commit/566d717ed13d711217f7158a027c2da9dcf6cc00))

### Bug Fixes

- **grid-react,grid-vue:** surface all FeatureConfig augmentations to published-dist consumers ([31b4263](https://github.com/OysteinAmundsen/toolbox/commit/31b426369ba59d598181ffc3b2cc91ab8579dfa8))
- **grid-react,grid-vue:** surface filtering FeatureConfig augmentation to consumers ([9b68117](https://github.com/OysteinAmundsen/toolbox/commit/9b6811792bcaf7f1be6274a3346259692ece9184))

## [1.9.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.9.0...grid-vue-1.9.1) (2026-05-28)

### Bug Fixes

- **grid-vue:** bridge VNode for masterDetail.detailRenderer and responsive.cardRenderer; export canonical MasterDetailConfig/ResponsivePluginConfig ([357de27](https://github.com/OysteinAmundsen/toolbox/commit/357de27fa473192bb4c5dbba37a6d0a0dbe2355f))
- **grid-vue:** rename framework-prefixed widening types to canonical names, deprecate Vue* aliases ([1a9c490](https://github.com/OysteinAmundsen/toolbox/commit/1a9c490b8ad6515cea2357051a9e55207d6b74c1))
- **grid-vue:** widen pinnedRows config types to allow framework-native renderers ([1368125](https://github.com/OysteinAmundsen/toolbox/commit/1368125f8d60a3d8a8b0943764ddf172e13cae9a))

## [1.9.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.8.0...grid-vue-1.9.0) (2026-05-25)

### Features

- **adapters:** add framework-native typing for grouping renderers (closes [#353](https://github.com/OysteinAmundsen/toolbox/issues/353)) ([#357](https://github.com/OysteinAmundsen/toolbox/issues/357)) ([74f002a](https://github.com/OysteinAmundsen/toolbox/commit/74f002a46312d6dd6d9ce20b96b5fcece3ee46e5))
- **adapters:** cache pinned-rows slot host elements; document framework usage (closes [#354](https://github.com/OysteinAmundsen/toolbox/issues/354)) ([#358](https://github.com/OysteinAmundsen/toolbox/issues/358)) ([ef61827](https://github.com/OysteinAmundsen/toolbox/commit/ef6182712b7bba135db4c35c45cc7c35fbdbb699))
- **grid-react,grid-vue,grid-angular:** adapter wrappers for shell-content APIs ([#355](https://github.com/OysteinAmundsen/toolbox/issues/355)) ([2baf8fa](https://github.com/OysteinAmundsen/toolbox/commit/2baf8fa086f9ff8521b3c8d43ed037bab0c531bb))
- **grid-vue:** add #header and #headerLabel slots to &lt;TbwGridColumn&gt; ([#350](https://github.com/OysteinAmundsen/toolbox/issues/350)) ([08ab19c](https://github.com/OysteinAmundsen/toolbox/commit/08ab19cc0d58832f3d2af1be3d06221293a4a01f))
- **grid:** add public 'render' event fired after every render-scheduler flush ([#345](https://github.com/OysteinAmundsen/toolbox/issues/345)) ([c7c8693](https://github.com/OysteinAmundsen/toolbox/commit/c7c8693112cb678c42b0c2e74d806458a5ad812c))

### Bug Fixes

- **grid-react/grid-vue:** keep FeatureName honest under typedoc's strict program ([7bb5de0](https://github.com/OysteinAmundsen/toolbox/commit/7bb5de0719e3ae6bb2c88586def6cb21714f58fd))

## [1.8.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.7.1...grid-vue-1.8.0) (2026-05-19)

### Features

- **grid/adapters:** add sticky-rows wrappers for angular/react/vue and missing row-drag-drop entry for react ([74e9fa7](https://github.com/OysteinAmundsen/toolbox/commit/74e9fa749df798a154e03005dd286462a7f591fc))
- **grid:** auto-suffix tag for multi-version coexistence ([#339](https://github.com/OysteinAmundsen/toolbox/issues/339)) ([#342](https://github.com/OysteinAmundsen/toolbox/issues/342)) ([5585171](https://github.com/OysteinAmundsen/toolbox/commit/558517172444bb7eaaaeac3ca18b5519a4ad79dd))

## [1.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.7.0...grid-vue-1.7.1) (2026-05-15)

### Bug Fixes

- **grid-react:** batch portal teardown to silence flushSync warnings ([#330](https://github.com/OysteinAmundsen/toolbox/issues/330)) ([#333](https://github.com/OysteinAmundsen/toolbox/issues/333)) ([b6b586a](https://github.com/OysteinAmundsen/toolbox/commit/b6b586a227ba39f111edc2a930cda94233046c2a))

## [1.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.6.1...grid-vue-1.7.0) (2026-05-13)

### Features

- **grid:** add emptyRenderer config for no-rows / error overlay ([#321](https://github.com/OysteinAmundsen/toolbox/issues/321)) ([#322](https://github.com/OysteinAmundsen/toolbox/issues/322)) ([63118e3](https://github.com/OysteinAmundsen/toolbox/commit/63118e308557bdbedb083b0c1bb20a279782217b))

## [1.6.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.6.0...grid-vue-1.6.1) (2026-05-10)

### Bug Fixes

- **grid,grid-react,grid-angular:** honor gridConfig.features in dedup and template bridges ([45983a3](https://github.com/OysteinAmundsen/toolbox/commit/45983a3d0ca4957b7011a25c63bddadd001ed4fc))

## [1.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.5.1...grid-vue-1.6.0) (2026-05-08)

### Features

- **grid-vue:** make TbwGridColumn generic over TRow/TValue ([#289](https://github.com/OysteinAmundsen/toolbox/issues/289)) ([4a00688](https://github.com/OysteinAmundsen/toolbox/commit/4a00688ed1ef06d1ae49f4104890519dbd89cf1d))

## [1.5.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.5.0...grid-vue-1.5.1) (2026-05-07)

### Bug Fixes

- **grid-vue,grid-react:** default cell/editor TValue generic to any ([#289](https://github.com/OysteinAmundsen/toolbox/issues/289)) ([#290](https://github.com/OysteinAmundsen/toolbox/issues/290)) ([66ec863](https://github.com/OysteinAmundsen/toolbox/commit/66ec8635c9591244952b217a6a7ad2b5ff0f37f4))

## [1.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.4.0...grid-vue-1.5.0) (2026-05-02)

### Features

- **adapters:** add 10 missing grid events to vue & angular + drift guard ([c524fbf](https://github.com/OysteinAmundsen/toolbox/commit/c524fbf809bbdd1450e38bd165ff40eb30a643de))
- **adapters:** bring grid-react and grid-vue to full surface-area parity ([8a7314d](https://github.com/OysteinAmundsen/toolbox/commit/8a7314d61d424ffadabe803db1ed13c67897bd5f))
- **grid/pinned-rows:** unified slots[] API (issue [#255](https://github.com/OysteinAmundsen/toolbox/issues/255)) ([#257](https://github.com/OysteinAmundsen/toolbox/issues/257)) ([8a84f0d](https://github.com/OysteinAmundsen/toolbox/commit/8a84f0dc27c64a68645a72ee6c1cda8ce59a6929))

### Bug Fixes

- **grid/pinned-rows:** render top slot wrappers when .header is nested in .rows-body ([d781366](https://github.com/OysteinAmundsen/toolbox/commit/d781366bf72bd52dc35dec74bacf56ac2692c9f8))

## [1.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.3.0...grid-vue-1.4.0) (2026-04-29)

### Features

- **grid-vue:** overlay editor ([#253](https://github.com/OysteinAmundsen/toolbox/issues/253)) ([ca478ff](https://github.com/OysteinAmundsen/toolbox/commit/ca478ff162b8dd83b247ec28e8eaabeac7096127))

### Bug Fixes

- **grid-react,grid-vue:** flush focused editor on before-edit-close so Tab commits pending input ([9cafde1](https://github.com/OysteinAmundsen/toolbox/commit/9cafde17303e832bf02ce6749922ac1980cb969b))
- **grid,grid-react,grid-vue,grid-angular:** release renderers and flush editors on cell teardown ([#250](https://github.com/OysteinAmundsen/toolbox/issues/250)) ([3121b5f](https://github.com/OysteinAmundsen/toolbox/commit/3121b5f091663514692b53bc59863836637915bb))

## [1.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.2.0...grid-vue-1.3.0) (2026-04-25)

### Features

- **grid:** RowDragDropPlugin — drag rows within and across grids ([#225](https://github.com/OysteinAmundsen/toolbox/issues/225)) ([#246](https://github.com/OysteinAmundsen/toolbox/issues/246)) ([4a22beb](https://github.com/OysteinAmundsen/toolbox/commit/4a22bebfcad0d26df2302290b73761b090f429d7))

## [1.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.1.0...grid-vue-1.2.0) (2026-04-22)

### Features

- **grid-vue:** column shorthand + columnDefaults + plugin dep validation; add adapter-conformance ([#237](https://github.com/OysteinAmundsen/toolbox/issues/237)) ([1f84ecc](https://github.com/OysteinAmundsen/toolbox/commit/1f84ecc5240f3d33cf78c70600d3cc465fcf9bf4))

### Bug Fixes

- **grid-vue:** mount TeleportManager + wire createToolPanelRenderer for context-preserving renderers ([#237](https://github.com/OysteinAmundsen/toolbox/issues/237)) ([84fe96d](https://github.com/OysteinAmundsen/toolbox/commit/84fe96d6f6d6c29c760ba310727003c169dd1e7b))

## [1.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-1.0.0...grid-vue-1.1.0) (2026-04-20)

### Features

- **grid:** expose tbw-scroll CustomEvent for scroll-driven consumer use cases ([#234](https://github.com/OysteinAmundsen/toolbox/issues/234)) ([259171e](https://github.com/OysteinAmundsen/toolbox/commit/259171ed2e0f1735f4d277f6ad223987ee616390))

## [1.0.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.11.5...grid-vue-1.0.0) (2026-04-16)

### ⚠ BREAKING CHANGES

- Remove ~106 deprecated APIs across grid core and all framework adapters.

### Features

- remove deprecated APIs for v2 ([#186](https://github.com/OysteinAmundsen/toolbox/issues/186)) ([c1b4a95](https://github.com/OysteinAmundsen/toolbox/commit/c1b4a95fbf74950d168ea0df706d31d0d813c930))

## [0.11.5](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.11.4...grid-vue-0.11.5) (2026-04-15)

### Bug Fixes

- **grid-vue:** replace createApp with teleports for Vue context preservation ([e2caf8b](https://github.com/OysteinAmundsen/toolbox/commit/e2caf8bdf304a2686014a6737a58f098b282ee66))
- **grid,grid-react:** thread gridEl for multi-grid portal resolution ([f18e397](https://github.com/OysteinAmundsen/toolbox/commit/f18e3975ccd22336bf65cbb44710dabe8781fe53))

## [0.11.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.11.3...grid-vue-0.11.4) (2026-04-13)

### Bug Fixes

- **grid-react,grid-vue:** add missing tooltip feature build entry ([b7c586c](https://github.com/OysteinAmundsen/toolbox/commit/b7c586c987ffb71a6f6083a994fb2559f4304fb5))

## [0.11.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.11.2...grid-vue-0.11.3) (2026-04-05)

### Bug Fixes

- **grid-vue,grid-react:** close adapter API parity gaps ([3ff3e9a](https://github.com/OysteinAmundsen/toolbox/commit/3ff3e9a8ae0d9e03bfa4ef73f6637a344f4c7a02))

## [0.11.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.11.1...grid-vue-0.11.2) (2026-03-29)

### Bug Fixes

- **grid-angular:** re-export feature type anchors to preserve FeatureConfig augmentation ([8d47822](https://github.com/OysteinAmundsen/toolbox/commit/8d4782291fd2475611160713e2d5d39ae391a358))

### Enhancements

- **grid-angular,grid-react,grid-vue:** add optional selector parameter to inject/use functions for multi-grid support ([c8e377d](https://github.com/OysteinAmundsen/toolbox/commit/c8e377d7c2af48ab865d77db97e873739bd46451))

## [0.11.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.11.0...grid-vue-0.11.1) (2026-03-26)

### Bug Fixes

- **grid-react,grid-vue:** forward options parameter in filtering proxy methods ([1f2a35f](https://github.com/OysteinAmundsen/toolbox/commit/1f2a35f1110e36216fbdf601377d8c9833b67bee))

## [0.11.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.10.3...grid-vue-0.11.0) (2026-03-26)

### Features

- **grid:** add TooltipPlugin with popover-based overflow tooltips ([61fc11c](https://github.com/OysteinAmundsen/toolbox/commit/61fc11c1b755b8eabbd019e37901e2a84ee8bf8a))

## [0.10.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.10.2...grid-vue-0.10.3) (2026-03-25)

### Enhancements

- **grid:** add filtering UX helpers — stale detection, set helpers, data ranges, blank toggle ([#166](https://github.com/OysteinAmundsen/toolbox/issues/166), [#167](https://github.com/OysteinAmundsen/toolbox/issues/167), [#168](https://github.com/OysteinAmundsen/toolbox/issues/168), [#169](https://github.com/OysteinAmundsen/toolbox/issues/169)) ([b5452a8](https://github.com/OysteinAmundsen/toolbox/commit/b5452a8d04eb73caa96216004c1e50ae7c155309))

## [0.10.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.10.1...grid-vue-0.10.2) (2026-03-17)

### Bug Fixes

- **grid,grid-react,grid-vue:** plug memory leaks in adapters, cache, and global handlers ([c69c86d](https://github.com/OysteinAmundsen/toolbox/commit/c69c86d1a93d2653a45832c28021a40e5b1563c8))

## [0.10.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.10.0...grid-vue-0.10.1) (2026-03-16)

### Enhancements

- **grid,grid-react,grid-vue,grid-angular:** allow columnGroups and per-group renderer in plugin config ([91960a9](https://github.com/OysteinAmundsen/toolbox/commit/91960a9ae1c5920abcc5ceed30f3c5f94a19ca3e))

## [0.10.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.9.0...grid-vue-0.10.0) (2026-03-15)

### Features

- **grid-vue:** expand event emits to 24 events, deprecate useGridEvent ([34bdc1b](https://github.com/OysteinAmundsen/toolbox/commit/34bdc1ba3de395549c8760b6dd0f39ba5b891b15))

### Enhancements

- **grid-angular:** migrate addEventListener to .on() API ([0592112](https://github.com/OysteinAmundsen/toolbox/commit/059211291721f450ba51c4a9bd8699297cc0866b))
- **grid-react:** migrate addEventListener to .on() API ([24ff2b2](https://github.com/OysteinAmundsen/toolbox/commit/24ff2b21dad39cc03f648e8365be5c4634190b6e))

## [0.9.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.8.0...grid-vue-0.9.0) (2026-03-14)

### Features

- **grid-angular,grid-react,grid-vue:** bridge all custom renderer callbacks ([4c01a08](https://github.com/OysteinAmundsen/toolbox/commit/4c01a0877a55a0fe26ae48a7b9c433ff728a82bb))

### Bug Fixes

- **grid-vue:** replace inline import() with static type import ([4ff1ee8](https://github.com/OysteinAmundsen/toolbox/commit/4ff1ee8868b600af05511a7d3a692bbd8cb44a80))

## [0.8.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.7.1...grid-vue-0.8.0) (2026-03-12)

### Features

- **grid:** add declarative features API for plugin configuration ([94fa3b4](https://github.com/OysteinAmundsen/toolbox/commit/94fa3b4fcfafb80f562d3458f369bfe9c5763b17))

### Bug Fixes

- **grid:** resolve adapter test aliases to source instead of dist ([deefc10](https://github.com/OysteinAmundsen/toolbox/commit/deefc1064d7f14364fc71b87682668fec047b236))

## [0.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.7.0...grid-vue-0.7.1) (2026-03-11)

### Bug Fixes

- **grid-angular:** use getPluginByName in adapter features ([acfb512](https://github.com/OysteinAmundsen/toolbox/commit/acfb5128d324ef9abed16902d609d25da99df0cb))
- **grid-react:** use getPluginByName in adapter features ([69d00bf](https://github.com/OysteinAmundsen/toolbox/commit/69d00bf7399e0b30f6fc5c54986482d9bc2ab52f))
- **grid-vue:** use getPluginByName in adapter features and composable ([f51808b](https://github.com/OysteinAmundsen/toolbox/commit/f51808bc9aa8b021cb30c07b675c7475c3e714f5))
- **grid:** recommend getPluginByName over getPlugin in docs and examples ([042b58b](https://github.com/OysteinAmundsen/toolbox/commit/042b58b2e429dc9cb7f4f278cbdd206d72b30ca3))

## [0.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.6.0...grid-vue-0.7.0) (2026-02-27)

### Features

- **grid:** add transaction API to UndoRedoPlugin for compound undo/redo ([b9d4132](https://github.com/OysteinAmundsen/toolbox/commit/b9d41326344969f8ba27542685833da5af8b5694))

## [0.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.5.2...grid-vue-0.6.0) (2026-02-25)

### Features

- **grid:** make getPluginByName type-safe and preferred plugin access method ([a69afef](https://github.com/OysteinAmundsen/toolbox/commit/a69afef45c5ccdf976e5d4c3286bd36f7d402cc4))

## [0.5.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.5.1...grid-vue-0.5.2) (2026-02-22)

### Bug Fixes

- **grid,grid-angular,grid-react,grid-vue:** add typesVersions for Jest/CommonJS type resolution ([#137](https://github.com/OysteinAmundsen/toolbox/issues/137)) ([cfdf327](https://github.com/OysteinAmundsen/toolbox/commit/cfdf3271916225926d27842569c0dbfdb0fb986c))

## [0.5.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.5.0...grid-vue-0.5.1) (2026-02-21)

### Bug Fixes

- **grid:** plug memory leaks in framework adapter lifecycle ([0612c88](https://github.com/OysteinAmundsen/toolbox/commit/0612c8820441fd73caf725cff75dd68422eceedf))

## [0.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.4.2...grid-vue-0.5.0) (2026-02-20)

### Features

- **grid, grid-angular, grid-react, grid-vue:** add getSelectedRows() to SelectionPlugin ([a0bb977](https://github.com/OysteinAmundsen/toolbox/commit/a0bb977f5e623149dc6a1b5a8f71aeeccc6466e5))

## [0.4.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.4.1...grid-vue-0.4.2) (2026-02-16)

### Bug Fixes

- **grid:** prevent editor memory leak via releaseCell lifecycle hook ([00d2ef5](https://github.com/OysteinAmundsen/toolbox/commit/00d2ef5a1803a5329713a728f031a466c9d7d824))
- **grid:** route type/config editors to editorViews for releaseCell cleanup ([4be2a0d](https://github.com/OysteinAmundsen/toolbox/commit/4be2a0d278183cb47ddab1442e5b81b29985b276))

## [0.4.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.4.0...grid-vue-0.4.1) (2026-02-15)

### Bug Fixes

- **grid:** fix test failures and update docs to use pinned property ([295a6c8](https://github.com/OysteinAmundsen/toolbox/commit/295a6c8dc0346ff1de700eca81b49732b17a17c0))

## [0.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.3.1...grid-vue-0.4.0) (2026-02-11)

### Features

- **grid-vue:** bridge filterPanelRenderer in framework adapters ([3923133](https://github.com/OysteinAmundsen/toolbox/commit/39231335334f0661c611a0e5c3ca40c5972a2f04))

### Bug Fixes

- **grid-vue:** re-exporting the GridConfig ([45f55f0](https://github.com/OysteinAmundsen/toolbox/commit/45f55f05ce860ce4087366c71afecdaee4913094))

## [0.3.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.3.0...grid-vue-0.3.1) (2026-02-09)

### Bug Fixes

- **grid-vue:** prevent double-wrapping of Vue renderers in demo and adapter ([5c19d34](https://github.com/OysteinAmundsen/toolbox/commit/5c19d346850add91e28ce3d5fae91ed3083bcf83))
- **grid-vue:** process config-based renderers/editors through adapter ([b7217db](https://github.com/OysteinAmundsen/toolbox/commit/b7217db3ab1fd9e610858ed0bf5a86ceaad1a21f))

## [0.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.2.0...grid-vue-0.3.0) (2026-02-07)

### Features

- **grid-angular,grid-react,grid-vue:** add feature-scoped hooks for selection and export ([41a06b6](https://github.com/OysteinAmundsen/toolbox/commit/41a06b66480f1ec4531cf83e681a6b4858dd54b9))
- **grid-angular,grid-react,grid-vue:** add feature-scoped hooks for undoRedo, filtering, print ([ee4f890](https://github.com/OysteinAmundsen/toolbox/commit/ee4f890ec2f55e8fc0bc766d25918a12f2e37d2f))
- **grid-angular,grid-react,grid-vue:** unify type names across framework bridges ([68505cf](https://github.com/OysteinAmundsen/toolbox/commit/68505cfcdb35bdd37ed716da4c276060cd718be4))
- **grid:** implement variable row height virtualization ([#55](https://github.com/OysteinAmundsen/toolbox/issues/55)) ([#119](https://github.com/OysteinAmundsen/toolbox/issues/119)) ([5b4efb7](https://github.com/OysteinAmundsen/toolbox/commit/5b4efb79f064e40ee3ed098805f5c7e655a6fc93))

## [0.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-vue-0.1.0...grid-vue-0.2.0) (2026-02-06)

### Features

- **grid-vue:** add type defaults support for parity with react/angular adapters ([292b5e6](https://github.com/OysteinAmundsen/toolbox/commit/292b5e63d60a0044c41d03d115bd22e293606010))
- **grid,grid-angular,grid-react,grid-vue:** add onBeforeEditClose callback for overlay support ([6a83c02](https://github.com/OysteinAmundsen/toolbox/commit/6a83c02a09ab357d6d2d876f8635c4948f8352a7))

## 0.1.0 (2026-02-01)

### Features

- **grid-vue:** [#72](https://github.com/OysteinAmundsen/toolbox/issues/72) vue 3 framework adapter toolbox webgrid vue ([#110](https://github.com/OysteinAmundsen/toolbox/issues/110)) ([d002329](https://github.com/OysteinAmundsen/toolbox/commit/d00232910d840e4dfe78b15ec9e1a6d2a1de66d8))
