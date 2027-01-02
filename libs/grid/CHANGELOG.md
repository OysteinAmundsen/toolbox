# Changelog

## Unreleased

### Bug Fixes

* **grid:** keep equal single-column sort values in source order instead of inheriting the previous sort order ([#711](https://github.com/OysteinAmundsen/toolbox/issues/711)).

## [3.15.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.14.1...grid-3.15.0) (2027-01-02)


### Features

* **grid/tooltip:** follow the browser's smooth-scroll setting for wheel, keys and middle-click ([#1062](https://github.com/OysteinAmundsen/toolbox/issues/1062)) ([#1123](https://github.com/OysteinAmundsen/toolbox/issues/1123)) ([21648d7](https://github.com/OysteinAmundsen/toolbox/commit/21648d7cd8642727fa64362c66cef12018e24a21)), refs [#920](https://github.com/OysteinAmundsen/toolbox/issues/920)


### Bug Fixes

* **editing/filtering:** keep in-place row changes when a pending filterHandler response arrives ([#1054](https://github.com/OysteinAmundsen/toolbox/issues/1054)) ([#1088](https://github.com/OysteinAmundsen/toolbox/issues/1088)) ([bfc7267](https://github.com/OysteinAmundsen/toolbox/commit/bfc7267b1ab06ba4d79e77907788c04dce59ac37))
* **editing/pinned-columns:** keep light-DOM editable and pinned when columns are rebuilt ([#825](https://github.com/OysteinAmundsen/toolbox/issues/825)) ([#1070](https://github.com/OysteinAmundsen/toolbox/issues/1070)) ([3cca7c2](https://github.com/OysteinAmundsen/toolbox/commit/3cca7c2d9c665a4a1b9fda0a3d2c5a7ec6ed2627))
* **editing:** honor popup-first Escape in grid mode ([#1042](https://github.com/OysteinAmundsen/toolbox/issues/1042)) ([#1053](https://github.com/OysteinAmundsen/toolbox/issues/1053)) ([1e7adab](https://github.com/OysteinAmundsen/toolbox/commit/1e7adabe32662a9203003c7230897501ebe72c78))
* **editing:** keep invalid-cell markers on their row through scroll, sort and inserts ([#757](https://github.com/OysteinAmundsen/toolbox/issues/757)) ([#1076](https://github.com/OysteinAmundsen/toolbox/issues/1076)) ([1567b11](https://github.com/OysteinAmundsen/toolbox/commit/1567b11848bf3925dfaae0df3de94e8dc9278f0d))
* **editing:** keep rows changed and dirty when their ID is edited ([#1075](https://github.com/OysteinAmundsen/toolbox/issues/1075)) ([#1102](https://github.com/OysteinAmundsen/toolbox/issues/1102)) ([27b4a3b](https://github.com/OysteinAmundsen/toolbox/commit/27b4a3bf9afdc51b1e7238a0057880a20655ecb0))
* **filtering:** apply filterHandler on column-state restore ([#764](https://github.com/OysteinAmundsen/toolbox/issues/764)) ([#1055](https://github.com/OysteinAmundsen/toolbox/issues/1055)) ([69123ea](https://github.com/OysteinAmundsen/toolbox/commit/69123eaa7e8e681a761496e0de31caab63eefe57))
* **filtering:** compute panel bounds without spreading values into Math.min/max ([#1046](https://github.com/OysteinAmundsen/toolbox/issues/1046)) ([746a87a](https://github.com/OysteinAmundsen/toolbox/commit/746a87a03455ad507a2a634c9a95b255c55b6d10)), refs [#855](https://github.com/OysteinAmundsen/toolbox/issues/855)
* **filtering:** re-filter rows on column-state restore and ignore filters of missing columns ([#766](https://github.com/OysteinAmundsen/toolbox/issues/766)) ([#1106](https://github.com/OysteinAmundsen/toolbox/issues/1106)) ([87a8a3f](https://github.com/OysteinAmundsen/toolbox/commit/87a8a3f0d45d5830bd4c25f2fe8bddae7afa3fe9))
* **filtering:** synchronize restored set-filter panel state ([#763](https://github.com/OysteinAmundsen/toolbox/issues/763)) ([#1052](https://github.com/OysteinAmundsen/toolbox/issues/1052)) ([5eb30ed](https://github.com/OysteinAmundsen/toolbox/commit/5eb30eded7875ca3081f7af0ff722d6504b35b77))
* **grid/print:** print the first displayed rows with maxRows ([#864](https://github.com/OysteinAmundsen/toolbox/issues/864)) ([#1056](https://github.com/OysteinAmundsen/toolbox/issues/1056)) ([e1d7ae4](https://github.com/OysteinAmundsen/toolbox/commit/e1d7ae406d6ccac4c4ee75270d2cf71cc97a8556))
* **grid/responsive:** skip hidden fields during keyboard navigation ([#1118](https://github.com/OysteinAmundsen/toolbox/issues/1118)) ([289ccd0](https://github.com/OysteinAmundsen/toolbox/commit/289ccd06a4905a8ccf678d5a792cfda9fd972bc3)), refs [#1110](https://github.com/OysteinAmundsen/toolbox/issues/1110)
* **grid/visibility:** apply light-DOM column changes after the first render ([#1050](https://github.com/OysteinAmundsen/toolbox/issues/1050)) ([#1096](https://github.com/OysteinAmundsen/toolbox/issues/1096)) ([c019496](https://github.com/OysteinAmundsen/toolbox/commit/c019496182c418441fb8d31cf21350794e8949cc))
* **grid:** commit a focused editor's draft before its row leaves the DOM ([#1058](https://github.com/OysteinAmundsen/toolbox/issues/1058)) ([#1067](https://github.com/OysteinAmundsen/toolbox/issues/1067)) ([00de79d](https://github.com/OysteinAmundsen/toolbox/commit/00de79d8bd6abebcf27c31e7fe3752dfa6bc298a))
* **grid:** keep an open externalView editor when its row re-renders ([#1066](https://github.com/OysteinAmundsen/toolbox/issues/1066)) ([#1089](https://github.com/OysteinAmundsen/toolbox/issues/1089)) ([ce588a6](https://github.com/OysteinAmundsen/toolbox/commit/ce588a6b1b5d133f4c54291a55fbad69f876819e))
* **grid:** keep column state when fitMode or shell content changes at runtime ([#1069](https://github.com/OysteinAmundsen/toolbox/issues/1069)) ([#1109](https://github.com/OysteinAmundsen/toolbox/issues/1109)) ([1dcf861](https://github.com/OysteinAmundsen/toolbox/commit/1dcf8618d2b14ccb4d993f6e4f90edd10d8c951f))
* **grid:** repaint plugin row state when keyboard navigation scrolls ([#1077](https://github.com/OysteinAmundsen/toolbox/issues/1077)) ([#1101](https://github.com/OysteinAmundsen/toolbox/issues/1101)) ([66e95fc](https://github.com/OysteinAmundsen/toolbox/commit/66e95fcc787a4b4e81c29851664dde34752a0188))
* **grid:** replace ReDoS-prone template expression regex with linear scanner ([#1124](https://github.com/OysteinAmundsen/toolbox/issues/1124)) ([d6c8076](https://github.com/OysteinAmundsen/toolbox/commit/d6c80761aeea4178a4879a222b9ef5904fadc5a0))
* **grid:** restore fixed widths when resetting a column ([#1114](https://github.com/OysteinAmundsen/toolbox/issues/1114)) ([92a61cd](https://github.com/OysteinAmundsen/toolbox/commit/92a61cd6bdd69954d0067d2a56395c30e066e01b))
* **grid:** stop value-only rows syncs from overwriting earlier host rows ([#1080](https://github.com/OysteinAmundsen/toolbox/issues/1080)) ([#1126](https://github.com/OysteinAmundsen/toolbox/issues/1126)) ([a31a2d5](https://github.com/OysteinAmundsen/toolbox/commit/a31a2d5314039ce27d2a780b2c82e639df023203))
* **grouping-rows:** show server aggregates and row counts for pre-defined groups ([#847](https://github.com/OysteinAmundsen/toolbox/issues/847)) ([#1078](https://github.com/OysteinAmundsen/toolbox/issues/1078)) ([0d8af82](https://github.com/OysteinAmundsen/toolbox/commit/0d8af82dc17f496856372d31fec5369043741496))
* **pinned-rows:** keep aggregation cells under pinned columns ([#798](https://github.com/OysteinAmundsen/toolbox/issues/798)) ([#1090](https://github.com/OysteinAmundsen/toolbox/issues/1090)) ([10877c5](https://github.com/OysteinAmundsen/toolbox/commit/10877c55a04918d7376631fad90a86767ac0927c))
* **responsive:** leave arrow keys to editors and inputs in card mode and skip hidden fields ([#804](https://github.com/OysteinAmundsen/toolbox/issues/804)) ([#1113](https://github.com/OysteinAmundsen/toolbox/issues/1113)) ([3f4b8d6](https://github.com/OysteinAmundsen/toolbox/commit/3f4b8d6d6c3e13fba18f9151cf19f717bcbfac14))
* **row-drag-drop:** move the whole selection in an intra-grid drag ([#794](https://github.com/OysteinAmundsen/toolbox/issues/794)) ([#1065](https://github.com/OysteinAmundsen/toolbox/issues/1065)) ([a59e472](https://github.com/OysteinAmundsen/toolbox/commit/a59e4728c5cc191b1dd46a992ebaec02d390ec0e))
* **sticky-rows:** keep stuck rows in sync with data and columns ([#797](https://github.com/OysteinAmundsen/toolbox/issues/797)) ([#1095](https://github.com/OysteinAmundsen/toolbox/issues/1095)) ([e6d27d7](https://github.com/OysteinAmundsen/toolbox/commit/e6d27d798209419a488e14d83d8c62f366fd5ed1))
* **tree:** keep keys of rows without an id unique and resolvable ([#785](https://github.com/OysteinAmundsen/toolbox/issues/785)) ([#1093](https://github.com/OysteinAmundsen/toolbox/issues/1093)) ([0ca7ebd](https://github.com/OysteinAmundsen/toolbox/commit/0ca7ebd8af040a1e224d184fadd95a65b96440cf))
* **tree:** rebuild the tree when updateRow replaces child rows ([#1043](https://github.com/OysteinAmundsen/toolbox/issues/1043)) ([#1061](https://github.com/OysteinAmundsen/toolbox/issues/1061)) ([e2c98c1](https://github.com/OysteinAmundsen/toolbox/commit/e2c98c18ab62a11e9de8a89b456e86709a23d81c))

## [3.14.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.14.0...grid-3.14.1) (2026-12-16)


### Bug Fixes

* **clipboard/selection:** leave Ctrl+C and Ctrl+A to text fields inside the grid ([#774](https://github.com/OysteinAmundsen/toolbox/issues/774)) ([#1032](https://github.com/OysteinAmundsen/toolbox/issues/1032)) ([268e4fc](https://github.com/OysteinAmundsen/toolbox/commit/268e4fc3a4246b263b358353060c7c10e080ac9e))
* **clipboard:** correct text paste quote and newline parsing ([#779](https://github.com/OysteinAmundsen/toolbox/issues/779)) ([#1017](https://github.com/OysteinAmundsen/toolbox/issues/1017)) ([9ae80f2](https://github.com/OysteinAmundsen/toolbox/commit/9ae80f24df87885c9818b4a2f99fecbdf969c160))
* **context-menu:** restore focus when the menu closes ([#780](https://github.com/OysteinAmundsen/toolbox/issues/780)) ([#1035](https://github.com/OysteinAmundsen/toolbox/issues/1035)) ([f3357e9](https://github.com/OysteinAmundsen/toolbox/commit/f3357e93966bdf2690ada2d0210d1c82c15c821c))
* **editing/undo-redo:** compare cyclic and binary values ([#1019](https://github.com/OysteinAmundsen/toolbox/issues/1019)) ([#1021](https://github.com/OysteinAmundsen/toolbox/issues/1021)) ([39b146c](https://github.com/OysteinAmundsen/toolbox/commit/39b146ca9c23069dfe7d5baa6bbb0be0eb94cf15))
* **editing/undo-redo:** restore nested fields and refresh accessor cache on revert ([#758](https://github.com/OysteinAmundsen/toolbox/issues/758)) ([#1034](https://github.com/OysteinAmundsen/toolbox/issues/1034)) ([f60d813](https://github.com/OysteinAmundsen/toolbox/commit/f60d8133894e93bddd99aa5fa6a8472d9df16544))
* **editing:** include filtered rows in change tracking ([#1014](https://github.com/OysteinAmundsen/toolbox/issues/1014)) ([#1025](https://github.com/OysteinAmundsen/toolbox/issues/1025)) ([523b125](https://github.com/OysteinAmundsen/toolbox/commit/523b1254280fa918601164592b9868df8f90caa7))
* **editing:** leave Space typed in a grid-mode editor to the editor ([#845](https://github.com/OysteinAmundsen/toolbox/issues/845)) ([#1037](https://github.com/OysteinAmundsen/toolbox/issues/1037)) ([25e1c4f](https://github.com/OysteinAmundsen/toolbox/commit/25e1c4fcded476a22fedb8f392d628187281b72b))
* **editing:** resolve dirty rows hidden by filtering ([#1014](https://github.com/OysteinAmundsen/toolbox/issues/1014)) ([#1023](https://github.com/OysteinAmundsen/toolbox/issues/1023)) ([96dc50d](https://github.com/OysteinAmundsen/toolbox/commit/96dc50d5ed5eac8bd2e5013a8c41e82b37983c5c))
* **filtering:** store checked values on first cascading set-filter apply ([#1030](https://github.com/OysteinAmundsen/toolbox/issues/1030)) ([#1033](https://github.com/OysteinAmundsen/toolbox/issues/1033)) ([ad80cc0](https://github.com/OysteinAmundsen/toolbox/commit/ad80cc037d06962298f30543f76f613f729911eb))
* **grid/tree:** resolve rows under collapsed ancestors ([#1018](https://github.com/OysteinAmundsen/toolbox/issues/1018)) ([#1024](https://github.com/OysteinAmundsen/toolbox/issues/1024)) ([b382031](https://github.com/OysteinAmundsen/toolbox/commit/b3820316dfec582717ab219b23e4269d2c7b8db1))
* **grid:** commit async sortHandler sorts only on success ([#743](https://github.com/OysteinAmundsen/toolbox/issues/743), [#917](https://github.com/OysteinAmundsen/toolbox/issues/917)) ([#1015](https://github.com/OysteinAmundsen/toolbox/issues/1015)) ([b039d28](https://github.com/OysteinAmundsen/toolbox/commit/b039d28553606b68b2cd715e75fe340c31140c98))
* **grid:** make touch momentum refresh-rate independent ([#708](https://github.com/OysteinAmundsen/toolbox/issues/708)) ([#1011](https://github.com/OysteinAmundsen/toolbox/issues/1011)) ([3a65574](https://github.com/OysteinAmundsen/toolbox/commit/3a65574da61329cf78b3041a122b633732e0a89f))
* **grouping-rows/master-detail/pivot/tree:** defer Space to non-form-field custom editors ([#1038](https://github.com/OysteinAmundsen/toolbox/issues/1038)) ([#1039](https://github.com/OysteinAmundsen/toolbox/issues/1039)) ([bbc2d4d](https://github.com/OysteinAmundsen/toolbox/commit/bbc2d4df91c1974766ff6e9703bddfa113c2ab17))
* **row-drag-drop:** clean up drags when the source detaches ([#795](https://github.com/OysteinAmundsen/toolbox/issues/795)) ([#1020](https://github.com/OysteinAmundsen/toolbox/issues/1020)) ([dee5821](https://github.com/OysteinAmundsen/toolbox/commit/dee5821fe210cb86fcabb54cf0fb735fddd60da4))
* **undo-redo:** don't apply grid history from text fields or open edits ([#1016](https://github.com/OysteinAmundsen/toolbox/issues/1016)) ([#1041](https://github.com/OysteinAmundsen/toolbox/issues/1041)) ([8b7f4f6](https://github.com/OysteinAmundsen/toolbox/commit/8b7f4f65bb7ac2fce8526a8856228ba0a91ead74))
* **undo-redo:** remove reverted edits from history ([#756](https://github.com/OysteinAmundsen/toolbox/issues/756)) ([#1010](https://github.com/OysteinAmundsen/toolbox/issues/1010)) ([64bb9b2](https://github.com/OysteinAmundsen/toolbox/commit/64bb9b211e7d9588fa6a5cd35722360742bb46b4))

## [3.14.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.13.1...grid-3.14.0) (2026-12-10)


### Features

* **filtering:** add cascading filter values ([#995](https://github.com/OysteinAmundsen/toolbox/issues/995)) ([#997](https://github.com/OysteinAmundsen/toolbox/issues/997)) ([d383e3a](https://github.com/OysteinAmundsen/toolbox/commit/d383e3abc60a03a8f945d50e37439db24978c658))
* **filtering:** expose cascading filter values ([#1003](https://github.com/OysteinAmundsen/toolbox/issues/1003)) ([#1006](https://github.com/OysteinAmundsen/toolbox/issues/1006)) ([675975d](https://github.com/OysteinAmundsen/toolbox/commit/675975de408ea98902ecff666b124565e38821aa))


### Bug Fixes

* **clipboard/selection:** honor Caps Lock for shortcuts ([#966](https://github.com/OysteinAmundsen/toolbox/issues/966)) ([#994](https://github.com/OysteinAmundsen/toolbox/issues/994)) ([941ca77](https://github.com/OysteinAmundsen/toolbox/commit/941ca774a2a14af943d419503fa9765d062ea600))
* **clipboard:** distinguish clipboard payload origins ([#1001](https://github.com/OysteinAmundsen/toolbox/issues/1001)) ([#1002](https://github.com/OysteinAmundsen/toolbox/issues/1002)) ([0eca48b](https://github.com/OysteinAmundsen/toolbox/commit/0eca48b6154e982333641cb50883984185d86e50)), closes [#1000](https://github.com/OysteinAmundsen/toolbox/issues/1000)
* **context-menu:** restore default actions ([#777](https://github.com/OysteinAmundsen/toolbox/issues/777)) ([#991](https://github.com/OysteinAmundsen/toolbox/issues/991)) ([3a5051b](https://github.com/OysteinAmundsen/toolbox/commit/3a5051bc3f804da5b1c7f945c6d92a8c0648a926))
* **export:** export data rows only ([#776](https://github.com/OysteinAmundsen/toolbox/issues/776)) ([#988](https://github.com/OysteinAmundsen/toolbox/issues/988)) ([e183c89](https://github.com/OysteinAmundsen/toolbox/commit/e183c892c0a61d52c7d37d3ed1d645cfe1726bf9))
* **export:** produce valid Excel XML for special values ([#778](https://github.com/OysteinAmundsen/toolbox/issues/778)) ([#992](https://github.com/OysteinAmundsen/toolbox/issues/992)) ([6ae132d](https://github.com/OysteinAmundsen/toolbox/commit/6ae132d8e9892ea7dcd905467f5ca6e2b775660b))
* **filtering:** prevent stale async filter results ([#765](https://github.com/OysteinAmundsen/toolbox/issues/765)) ([#987](https://github.com/OysteinAmundsen/toolbox/issues/987)) ([ce613f7](https://github.com/OysteinAmundsen/toolbox/commit/ce613f78c079f7c5ed08caed0779b2d18d1b0b92))
* **filtering:** restore filter panel keyboard focus ([#857](https://github.com/OysteinAmundsen/toolbox/issues/857)) ([#993](https://github.com/OysteinAmundsen/toolbox/issues/993)) ([4298861](https://github.com/OysteinAmundsen/toolbox/commit/4298861c320abef08e50578258e2110353ddb13e))
* **grid:** clear stale recycled row heights ([#730](https://github.com/OysteinAmundsen/toolbox/issues/730)) ([#1004](https://github.com/OysteinAmundsen/toolbox/issues/1004)) ([c06ecb2](https://github.com/OysteinAmundsen/toolbox/commit/c06ecb2a862abc83d887d7269044d7526c9a8012))
* **grid:** clear stale updates across grid disconnect ([#750](https://github.com/OysteinAmundsen/toolbox/issues/750)) ([#999](https://github.com/OysteinAmundsen/toolbox/issues/999)) ([e822a4d](https://github.com/OysteinAmundsen/toolbox/commit/e822a4db6be5518b3582ac9243a8b1cfb0432254))
* **grid:** dispatch mouse-up for cancelled cell press ([#851](https://github.com/OysteinAmundsen/toolbox/issues/851)) ([#1008](https://github.com/OysteinAmundsen/toolbox/issues/1008)) ([a46b172](https://github.com/OysteinAmundsen/toolbox/commit/a46b1729c034592b63944ae39b98d3a587103f72))
* **grid:** honor RTL scroll direction ([#850](https://github.com/OysteinAmundsen/toolbox/issues/850)) ([#1005](https://github.com/OysteinAmundsen/toolbox/issues/1005)) ([c182802](https://github.com/OysteinAmundsen/toolbox/commit/c182802ae50ade9212bdc0e091127fa3cf7de2cd))
* **grid:** keep virtual cells out of tab order ([#881](https://github.com/OysteinAmundsen/toolbox/issues/881)) ([#1009](https://github.com/OysteinAmundsen/toolbox/issues/1009)) ([6dea2ec](https://github.com/OysteinAmundsen/toolbox/commit/6dea2ecb15b9b3401ab9f318b0667ff3dfefc06a))
* **grid:** prevent resize tap and abort state leaks ([#728](https://github.com/OysteinAmundsen/toolbox/issues/728)) ([#996](https://github.com/OysteinAmundsen/toolbox/issues/996)) ([f15f0fe](https://github.com/OysteinAmundsen/toolbox/commit/f15f0feb263ce020d1e8ebe586c5df404348482a))
* **grid:** reobserve row height after pool replacement ([#727](https://github.com/OysteinAmundsen/toolbox/issues/727)) ([#990](https://github.com/OysteinAmundsen/toolbox/issues/990)) ([b735111](https://github.com/OysteinAmundsen/toolbox/commit/b7351112027d2f9d3e5a68701346dc1f7e6ab9ef))
* **grid:** reset touch state after teardown ([#852](https://github.com/OysteinAmundsen/toolbox/issues/852)) ([#1007](https://github.com/OysteinAmundsen/toolbox/issues/1007)) ([c7343e3](https://github.com/OysteinAmundsen/toolbox/commit/c7343e302611938a103a7ad013af3c74bc2b8a89))
* **grid:** skip synthetic rows in rowHeight callbacks ([#729](https://github.com/OysteinAmundsen/toolbox/issues/729)) ([#998](https://github.com/OysteinAmundsen/toolbox/issues/998)) ([2557ffb](https://github.com/OysteinAmundsen/toolbox/commit/2557ffb87541bbb67c54f416b83f580919627c79))

## [3.13.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.13.0...grid-3.13.1) (2026-12-04)


### Bug Fixes

* **context-menu:** close the menu on outside clicks that stop propagation ([#972](https://github.com/OysteinAmundsen/toolbox/issues/972)) ([#977](https://github.com/OysteinAmundsen/toolbox/issues/977)) ([47869af](https://github.com/OysteinAmundsen/toolbox/commit/47869af39e9d1cb175cce80a2c5c1e2000e79b5f))
* **context-menu:** vertically center the submenu arrow with the item label ([#935](https://github.com/OysteinAmundsen/toolbox/issues/935)) ([#936](https://github.com/OysteinAmundsen/toolbox/issues/936)) ([303c165](https://github.com/OysteinAmundsen/toolbox/commit/303c1659301f3f84980e0fd9aa13b415d9039a94))
* **editing:** name and focus editors that mount after the post-mount microtask ([#950](https://github.com/OysteinAmundsen/toolbox/issues/950)) ([#955](https://github.com/OysteinAmundsen/toolbox/issues/955)) ([012d7df](https://github.com/OysteinAmundsen/toolbox/commit/012d7df6ae46a050a12eeb884b69e2e57f53612a))
* **editing:** prevent Tab traps in grid mode ([#882](https://github.com/OysteinAmundsen/toolbox/issues/882)) ([#985](https://github.com/OysteinAmundsen/toolbox/issues/985)) ([676de21](https://github.com/OysteinAmundsen/toolbox/commit/676de214217a55fb927e6d915dc26ff18e1d07ba))
* **export:** keep formatted numbers unescaped in CSV export ([#866](https://github.com/OysteinAmundsen/toolbox/issues/866)) ([#961](https://github.com/OysteinAmundsen/toolbox/issues/961)) ([8046fd7](https://github.com/OysteinAmundsen/toolbox/commit/8046fd79ad7fde686aa35e08216abb6f9be8dbfb))
* **filtering/context-menu:** use the grid's filter icon in context-menu items ([#934](https://github.com/OysteinAmundsen/toolbox/issues/934)) ([#937](https://github.com/OysteinAmundsen/toolbox/issues/937)) ([6fe2b1f](https://github.com/OysteinAmundsen/toolbox/commit/6fe2b1f3c749386b9c20e1964737060ac7b95614))
* **filtering:** call adapter type-default filterPanelRenderer ([#953](https://github.com/OysteinAmundsen/toolbox/issues/953)) ([#960](https://github.com/OysteinAmundsen/toolbox/issues/960)) ([671605c](https://github.com/OysteinAmundsen/toolbox/commit/671605c7b5e00f1c1269838c06291af58ed49d24))
* **filtering:** close the filter panel on right-click outside and keep it anchored across header re-renders ([#952](https://github.com/OysteinAmundsen/toolbox/issues/952)) ([#958](https://github.com/OysteinAmundsen/toolbox/issues/958)) ([202f37f](https://github.com/OysteinAmundsen/toolbox/commit/202f37f6f1232754eb897fa7468828decaa23496))
* **filtering:** keep unrepresentable filters on unchanged Apply in number/date panels ([#930](https://github.com/OysteinAmundsen/toolbox/issues/930)) ([#940](https://github.com/OysteinAmundsen/toolbox/issues/940)) ([dfd2dbf](https://github.com/OysteinAmundsen/toolbox/commit/dfd2dbf4cd49e48019f131dd9b9b77ff1d2c99b4))
* **filtering:** report the real filteredRowCount in local filter-change events ([#856](https://github.com/OysteinAmundsen/toolbox/issues/856)) ([#975](https://github.com/OysteinAmundsen/toolbox/issues/975)) ([83d1c79](https://github.com/OysteinAmundsen/toolbox/commit/83d1c796ad49882facbe9bb216b3400a38a1f4b5))
* **filtering:** select whole local days in date filter bounds ([#762](https://github.com/OysteinAmundsen/toolbox/issues/762)) ([#948](https://github.com/OysteinAmundsen/toolbox/issues/948)) ([d78db34](https://github.com/OysteinAmundsen/toolbox/commit/d78db34590da73d3da9f5760cd425cf59c1d4748))
* **grid-react:** portal config renderers into the owning grid when several DataGrids are mounted ([#826](https://github.com/OysteinAmundsen/toolbox/issues/826)) ([#946](https://github.com/OysteinAmundsen/toolbox/issues/946)) ([f1939f7](https://github.com/OysteinAmundsen/toolbox/commit/f1939f780a258b3a08330b86eda03208f08a10c6))
* **grid-vue:** keep host app context for renderers when several TbwGrid are mounted ([#832](https://github.com/OysteinAmundsen/toolbox/issues/832)) ([#947](https://github.com/OysteinAmundsen/toolbox/issues/947)) ([f3c355f](https://github.com/OysteinAmundsen/toolbox/commit/f3c355fb27bacd0d66cbc4888ca5f2a8ff3c362d))
* **grid/pivot:** treat whitespace-only strings as blank in numeric aggregators ([#875](https://github.com/OysteinAmundsen/toolbox/issues/875)) ([#967](https://github.com/OysteinAmundsen/toolbox/issues/967)) ([2fc32cc](https://github.com/OysteinAmundsen/toolbox/commit/2fc32cce6f1c54dd5b8968f8f4051371f1154aaa))
* **grid:** apply adapter type defaults' width, cellClass and other column keys ([#942](https://github.com/OysteinAmundsen/toolbox/issues/942)) ([#956](https://github.com/OysteinAmundsen/toolbox/issues/956)) ([628912f](https://github.com/OysteinAmundsen/toolbox/commit/628912f094ec62eb875ac694d06b310a93ff22f5))
* **grid:** apply coarse-pointer sort-indicator touch target ([#921](https://github.com/OysteinAmundsen/toolbox/issues/921)) ([#964](https://github.com/OysteinAmundsen/toolbox/issues/964)) ([48159e0](https://github.com/OysteinAmundsen/toolbox/commit/48159e009b0e4f129fb28f7b23eb5809e32e1bb2))
* **grid:** make every plugin icon themable; submenu arrow supports -mask ([#938](https://github.com/OysteinAmundsen/toolbox/issues/938)) ([#941](https://github.com/OysteinAmundsen/toolbox/issues/941)) ([292ba97](https://github.com/OysteinAmundsen/toolbox/commit/292ba97e2e1ce6ba5d89cce460c765432b8fcf0a))
* **grid:** mark formatDateValue export internal ([#979](https://github.com/OysteinAmundsen/toolbox/issues/979)) ([#981](https://github.com/OysteinAmundsen/toolbox/issues/981)) ([47e8986](https://github.com/OysteinAmundsen/toolbox/commit/47e8986f367f1657a12055bee688b87ff617eecb))
* **grid:** rebuild loading overlay when a same-tick gridConfig changes loadingRenderer ([#949](https://github.com/OysteinAmundsen/toolbox/issues/949)) ([#954](https://github.com/OysteinAmundsen/toolbox/issues/954)) ([25b41fd](https://github.com/OysteinAmundsen/toolbox/commit/25b41fd48123af88930f4be2217e1dabc4bb27ec))
* **grid:** remove unregistered and disconnected grids' adopted stylesheets ([#725](https://github.com/OysteinAmundsen/toolbox/issues/725)) ([#976](https://github.com/OysteinAmundsen/toolbox/issues/976)) ([2f34c2c](https://github.com/OysteinAmundsen/toolbox/commit/2f34c2c401cf0a8047121514ac53d2b23d30aabb))
* **grouping-rows:** resolve grouped sort fields across value collisions ([#848](https://github.com/OysteinAmundsen/toolbox/issues/848)) ([#982](https://github.com/OysteinAmundsen/toolbox/issues/982)) ([a088d74](https://github.com/OysteinAmundsen/toolbox/commit/a088d74c2bf50937a6f8ca7cf30c89aa19bae379))
* **multi-sort:** keep afterRender off nested grids' header cells ([#769](https://github.com/OysteinAmundsen/toolbox/issues/769)) ([#980](https://github.com/OysteinAmundsen/toolbox/issues/980)) ([6bc86e0](https://github.com/OysteinAmundsen/toolbox/commit/6bc86e05ad80cf779dcf8d4bacbd0bac2b70a31d))
* **multi-sort:** sort columns with a dotted field path ([#770](https://github.com/OysteinAmundsen/toolbox/issues/770)) ([#973](https://github.com/OysteinAmundsen/toolbox/issues/973)) ([a60c733](https://github.com/OysteinAmundsen/toolbox/commit/a60c7332159a1e819ad3f429a34bbf5b59b44cff))
* **pivot:** reaggregate totals from source rows ([#782](https://github.com/OysteinAmundsen/toolbox/issues/782)) ([#983](https://github.com/OysteinAmundsen/toolbox/issues/983)) ([9d69fbc](https://github.com/OysteinAmundsen/toolbox/commit/9d69fbc6c9510ee7e75cbc6ea9ca9fc306ac1226))
* **print:** escape the grid id in the isolated-print stylesheet ([#865](https://github.com/OysteinAmundsen/toolbox/issues/865)) ([#963](https://github.com/OysteinAmundsen/toolbox/issues/963)) ([2c8ae09](https://github.com/OysteinAmundsen/toolbox/commit/2c8ae09be7cb3b0af934156165ccc4e22f41d7f8))
* **server-side:** validate getRows() results and back off failed blocks ([#802](https://github.com/OysteinAmundsen/toolbox/issues/802)) ([#951](https://github.com/OysteinAmundsen/toolbox/issues/951)) ([fdae0aa](https://github.com/OysteinAmundsen/toolbox/commit/fdae0aad97cf32f8544d47452b2797c0c91ef116))
* **undo-redo:** match undo/redo shortcuts case-insensitively ([#759](https://github.com/OysteinAmundsen/toolbox/issues/759)) ([#969](https://github.com/OysteinAmundsen/toolbox/issues/969)) ([a4971cf](https://github.com/OysteinAmundsen/toolbox/commit/a4971cf7a82d0b5b4f7a5f99e51a0542cc7da7f4))

## [3.13.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.12.5...grid-3.13.0) (2026-12-03)


### Features

* **context-menu:** one top-level slot per plugin, nested flyouts for the rest ([#922](https://github.com/OysteinAmundsen/toolbox/issues/922)) ([#924](https://github.com/OysteinAmundsen/toolbox/issues/924)) ([6cd870d](https://github.com/OysteinAmundsen/toolbox/commit/6cd870d83a2dd626f11638fcfb3b01d0525b3fb5))
* **grid/context-menu/filtering:** opt-in filtering slots in the context menu ([#919](https://github.com/OysteinAmundsen/toolbox/issues/919)) ([#927](https://github.com/OysteinAmundsen/toolbox/issues/927)) ([3857de9](https://github.com/OysteinAmundsen/toolbox/commit/3857de909d2d97325079ba6b85edb32ef5c7af79))


### Bug Fixes

* **clipboard/selection:** guard nested grid events ([#773](https://github.com/OysteinAmundsen/toolbox/issues/773)) ([#916](https://github.com/OysteinAmundsen/toolbox/issues/916)) ([d5573e7](https://github.com/OysteinAmundsen/toolbox/commit/d5573e7d245675b1ec4793c1da57c0f2316240a6))
* **clipboard:** preserve source rows during paste ([#772](https://github.com/OysteinAmundsen/toolbox/issues/772)) ([#897](https://github.com/OysteinAmundsen/toolbox/issues/897)) ([00011da](https://github.com/OysteinAmundsen/toolbox/commit/00011da0b2aef81b08a61c8979802bb430649771))
* **editing:** preserve built-in editor value types ([#754](https://github.com/OysteinAmundsen/toolbox/issues/754)) ([#909](https://github.com/OysteinAmundsen/toolbox/issues/909)) ([0b60b29](https://github.com/OysteinAmundsen/toolbox/commit/0b60b2963d4c62bb9bc2fa6d12e78870ebc1e23d))
* **editing:** preserve dates during row editing ([#753](https://github.com/OysteinAmundsen/toolbox/issues/753)) ([#899](https://github.com/OysteinAmundsen/toolbox/issues/899)) ([e3a9200](https://github.com/OysteinAmundsen/toolbox/commit/e3a92009d608a98d05c5ed04d9fbc352da101afe))
* **grid-angular:** destroy recycled renderer views and components ([#813](https://github.com/OysteinAmundsen/toolbox/issues/813)) ([#905](https://github.com/OysteinAmundsen/toolbox/issues/905)) ([34ba478](https://github.com/OysteinAmundsen/toolbox/commit/34ba4783ae007e0454d10a340179c91cba949cd9))
* **grid-angular:** isolate per-grid template adapters ([#812](https://github.com/OysteinAmundsen/toolbox/issues/812)) ([#908](https://github.com/OysteinAmundsen/toolbox/issues/908)) ([a87941c](https://github.com/OysteinAmundsen/toolbox/commit/a87941c0dca695c3ccbc8203a5f13c727a2c8e01))
* **grid/export/pinned-rows:** read selection via the query bus, drop phantom getPluginState ([#747](https://github.com/OysteinAmundsen/toolbox/issues/747)) ([#926](https://github.com/OysteinAmundsen/toolbox/issues/926)) ([394219c](https://github.com/OysteinAmundsen/toolbox/commit/394219cdb121fed584d58fd5219e78a26e5d37d4))
* **grid/shell:** remove shell document listeners on grid disconnect ([#723](https://github.com/OysteinAmundsen/toolbox/issues/723)) ([#876](https://github.com/OysteinAmundsen/toolbox/issues/876)) ([85b952c](https://github.com/OysteinAmundsen/toolbox/commit/85b952c0f31ba0944d80d7f6a9e4809e032197da))
* **grid:** announce into the grid's own live region, not the select-all label ([#745](https://github.com/OysteinAmundsen/toolbox/issues/745)) ([#880](https://github.com/OysteinAmundsen/toolbox/issues/880)) ([ec7da0a](https://github.com/OysteinAmundsen/toolbox/commit/ec7da0afbbcceb03627d2ebf005f8a7019f98b0c))
* **grid:** block SVG SMIL javascript URL injection ([#842](https://github.com/OysteinAmundsen/toolbox/issues/842)) ([#884](https://github.com/OysteinAmundsen/toolbox/issues/884)) ([1b1ceed](https://github.com/OysteinAmundsen/toolbox/commit/1b1ceed33697fc39b8225f0f38d0c2e4e199ff3e))
* **grid:** drop stale PublicGrid tool-panel types and guard shell tree-shaking ([#721](https://github.com/OysteinAmundsen/toolbox/issues/721)) ([#724](https://github.com/OysteinAmundsen/toolbox/issues/724)) ([ab07b53](https://github.com/OysteinAmundsen/toolbox/commit/ab07b53b1cbc168f222e32920a42968afa67021c))
* **grid:** format and infer ISO date-only values correctly ([#737](https://github.com/OysteinAmundsen/toolbox/issues/737)) ([#912](https://github.com/OysteinAmundsen/toolbox/issues/912)) ([fa7ec60](https://github.com/OysteinAmundsen/toolbox/commit/fa7ec608bc5b0d0501d129beb82710d2eb5dc748))
* **grid:** handle incomparable built-in sort values ([#738](https://github.com/OysteinAmundsen/toolbox/issues/738)) ([#911](https://github.com/OysteinAmundsen/toolbox/issues/911)) ([d0fdb4a](https://github.com/OysteinAmundsen/toolbox/commit/d0fdb4ae882d5628c026fb59d6be7dc4f934f8cc))
* **grid:** infer columns when rows arrive after the first render ([#735](https://github.com/OysteinAmundsen/toolbox/issues/735)) ([#877](https://github.com/OysteinAmundsen/toolbox/issues/877)) ([7a94767](https://github.com/OysteinAmundsen/toolbox/commit/7a9476734152a68ef7ee562cdebca59d5ef27376))
* **grid:** keep single-column ties in source order ([#711](https://github.com/OysteinAmundsen/toolbox/issues/711)) ([#712](https://github.com/OysteinAmundsen/toolbox/issues/712)) ([4d1cdfd](https://github.com/OysteinAmundsen/toolbox/commit/4d1cdfdeaa15e2a54702087075369435bb40af3b))
* **grid:** let Tab leave the grid at its edges and when empty ([#746](https://github.com/OysteinAmundsen/toolbox/issues/746)) ([#883](https://github.com/OysteinAmundsen/toolbox/issues/883)) ([2ec7a55](https://github.com/OysteinAmundsen/toolbox/commit/2ec7a550d6c5e73f735d2617ba9ec17732c98cab))
* **grid:** never mutate or freeze source columns during config merge ([#736](https://github.com/OysteinAmundsen/toolbox/issues/736)) ([#878](https://github.com/OysteinAmundsen/toolbox/issues/878)) ([1181b36](https://github.com/OysteinAmundsen/toolbox/commit/1181b3645a56d72ce25149f41ff55f0618a5b3e7))
* **grid:** never write through a plugin's userConfig on feature re-resolution ([#744](https://github.com/OysteinAmundsen/toolbox/issues/744)) ([#879](https://github.com/OysteinAmundsen/toolbox/issues/879)) ([dbd7a5d](https://github.com/OysteinAmundsen/toolbox/commit/dbd7a5dafe37dbe078bd428c9c804bd30bb79e59))
* **grid:** preserve CSS track widths in column state ([#742](https://github.com/OysteinAmundsen/toolbox/issues/742)) ([#913](https://github.com/OysteinAmundsen/toolbox/issues/913)) ([b27b3b9](https://github.com/OysteinAmundsen/toolbox/commit/b27b3b9cfadddcbff8f38b4db9a8e6d3c3cd029a))
* **grid:** preserve header focus across rebuilds ([#726](https://github.com/OysteinAmundsen/toolbox/issues/726)) ([#910](https://github.com/OysteinAmundsen/toolbox/issues/910)) ([d2fcaf6](https://github.com/OysteinAmundsen/toolbox/commit/d2fcaf6053e11068846a8f52819f87fb36d8d1ef))
* **grouping-rows:** render rows with a shorter or empty groupOn path ([#783](https://github.com/OysteinAmundsen/toolbox/issues/783)) ([#929](https://github.com/OysteinAmundsen/toolbox/issues/929)) ([32e39b8](https://github.com/OysteinAmundsen/toolbox/commit/32e39b82be1640f2a88f9745fc4c447d15914efc))
* **row-drag-drop:** scroll the real viewport for edge auto-scroll ([#792](https://github.com/OysteinAmundsen/toolbox/issues/792)) ([#900](https://github.com/OysteinAmundsen/toolbox/issues/900)) ([61ed138](https://github.com/OysteinAmundsen/toolbox/commit/61ed13852c303f05bc07eda8798324db7e6518cb))


### Performance Improvements

* **grid:** cut core bundle gzip by ~3 kB (post-minify, CSS cleanup, dedupe) ([#923](https://github.com/OysteinAmundsen/toolbox/issues/923)) ([93bf5be](https://github.com/OysteinAmundsen/toolbox/commit/93bf5be796fe9356787fed220a803a8962412af8))
* **grid:** reuse the row model on same-content gridConfig reassignment ([#710](https://github.com/OysteinAmundsen/toolbox/issues/710)) ([#714](https://github.com/OysteinAmundsen/toolbox/issues/714)) ([8f1a725](https://github.com/OysteinAmundsen/toolbox/commit/8f1a725494be6494a6872a271b85fdc8367607a2))

## [3.12.5](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.12.4...grid-3.12.5) (2026-11-27)


### Bug Fixes

* **column-virtualization/responsive:** show all card columns ([#635](https://github.com/OysteinAmundsen/toolbox/issues/635)) ([#702](https://github.com/OysteinAmundsen/toolbox/issues/702)) ([29b94bf](https://github.com/OysteinAmundsen/toolbox/commit/29b94bf8cd4e79d8555e1210df08fc5a69aa862c))
* **grid-react:** refresh feature callbacks without losing state ([#685](https://github.com/OysteinAmundsen/toolbox/issues/685)) ([#700](https://github.com/OysteinAmundsen/toolbox/issues/700)) ([3074a41](https://github.com/OysteinAmundsen/toolbox/commit/3074a41e9d95f160cfd7cb67cbdad2eadfacf635))
* **grid:** apply transactions to hidden source rows ([#689](https://github.com/OysteinAmundsen/toolbox/issues/689)) ([#691](https://github.com/OysteinAmundsen/toolbox/issues/691)) ([3e04c9d](https://github.com/OysteinAmundsen/toolbox/commit/3e04c9df00065ee8527e4920452ce25e6c4628f3))
* **grid:** isolate accessor caches by column ([#688](https://github.com/OysteinAmundsen/toolbox/issues/688)) ([#696](https://github.com/OysteinAmundsen/toolbox/issues/696)) ([9957a35](https://github.com/OysteinAmundsen/toolbox/commit/9957a35a590c60482eca0c3301be4cd359fc1765))
* **grid:** make no-arg invalidateAccessorCache() clear the entire cache ([#687](https://github.com/OysteinAmundsen/toolbox/issues/687)) ([#692](https://github.com/OysteinAmundsen/toolbox/issues/692)) ([4e04f78](https://github.com/OysteinAmundsen/toolbox/commit/4e04f780486001215fbb9eadc48c0332384a32fa))
* **grid:** optimize bulk transaction row processing ([#693](https://github.com/OysteinAmundsen/toolbox/issues/693)) ([#694](https://github.com/OysteinAmundsen/toolbox/issues/694)) ([8feb2bc](https://github.com/OysteinAmundsen/toolbox/commit/8feb2bcf981c39fcd138a140a09219a701cb4d16))
* **grid:** refresh virtual scroll mapping before windowing ([#681](https://github.com/OysteinAmundsen/toolbox/issues/681)) ([#697](https://github.com/OysteinAmundsen/toolbox/issues/697)) ([4613f53](https://github.com/OysteinAmundsen/toolbox/commit/4613f5372c3b2fcd8c0c806ac3e043efd6535cb6))
* **grid:** wait for pending forceLayout render ([#682](https://github.com/OysteinAmundsen/toolbox/issues/682)) ([#698](https://github.com/OysteinAmundsen/toolbox/issues/698)) ([1d51b89](https://github.com/OysteinAmundsen/toolbox/commit/1d51b89139cd0857e845215a7db9b3b72c535890))

## [3.12.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.12.3...grid-3.12.4) (2026-11-21)


### Bug Fixes

* **column-virtualization:** re-window on host resize and in-place column width changes ([#641](https://github.com/OysteinAmundsen/toolbox/issues/641)) ([#675](https://github.com/OysteinAmundsen/toolbox/issues/675)) ([95fbabc](https://github.com/OysteinAmundsen/toolbox/commit/95fbabc8858b07a2309d5dfe54d1f200c2026721))
* **pinned-columns:** re-measure sticky offsets after an in-place column resize ([#676](https://github.com/OysteinAmundsen/toolbox/issues/676)) ([#677](https://github.com/OysteinAmundsen/toolbox/issues/677)) ([8511c43](https://github.com/OysteinAmundsen/toolbox/commit/8511c4386429a6697493d5fa0279208456417f24))
* **tree:** allow row drag-drop into an emptied folder ([#670](https://github.com/OysteinAmundsen/toolbox/issues/670)) ([#672](https://github.com/OysteinAmundsen/toolbox/issues/672)) ([3d152b8](https://github.com/OysteinAmundsen/toolbox/commit/3d152b8b7ca2b411babea36ad09b01e719d0b500))
* **tree:** keep the tree engaged once every folder is emptied by row moves ([#671](https://github.com/OysteinAmundsen/toolbox/issues/671)) ([#674](https://github.com/OysteinAmundsen/toolbox/issues/674)) ([5d29eb9](https://github.com/OysteinAmundsen/toolbox/commit/5d29eb933c292652dfc62b249dbbdc77456cc108))

## [3.12.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.12.2...grid-3.12.3) (2026-11-20)


### Bug Fixes

* **grid/row-drag-drop/tree/grouping-rows:** move tree rows with their subtrees and resolve row moves by identity ([#663](https://github.com/OysteinAmundsen/toolbox/issues/663)) ([#664](https://github.com/OysteinAmundsen/toolbox/issues/664)) ([f5580b9](https://github.com/OysteinAmundsen/toolbox/commit/f5580b92dbab605719079395a2e04928b133d54d))
* **row-drag-drop:** resolve cross-window move removal from the source's tracked drag, not echoed dragstart indices ([#666](https://github.com/OysteinAmundsen/toolbox/issues/666)) ([#669](https://github.com/OysteinAmundsen/toolbox/issues/669)) ([60ff546](https://github.com/OysteinAmundsen/toolbox/commit/60ff5464d2753edd35fe20a69155f7c7d73917e0))

## [3.12.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.12.1...grid-3.12.2) (2026-11-17)


### Bug Fixes

* **grid:** keep omitted light-DOM sortable undefined so column and type defaults apply ([#661](https://github.com/OysteinAmundsen/toolbox/issues/661)) ([0ee4647](https://github.com/OysteinAmundsen/toolbox/commit/0ee4647a0234f9317c451571e8afb67f57aca79f))

## [3.12.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.12.0...grid-3.12.1) (2026-11-16)


### Bug Fixes

* **grid/grid-react/grid-vue:** emit ESM-valid .js specifiers in published .d.ts for node16/nodenext ([#659](https://github.com/OysteinAmundsen/toolbox/issues/659)) ([#660](https://github.com/OysteinAmundsen/toolbox/issues/660)) ([ab17ae9](https://github.com/OysteinAmundsen/toolbox/commit/ab17ae9b7e456d9504b202f861d86706079ae081))


### Enhancements

* **shell:** support resizing push-mode tool panels ([#656](https://github.com/OysteinAmundsen/toolbox/issues/656)) ([#657](https://github.com/OysteinAmundsen/toolbox/issues/657)) ([d6704b4](https://github.com/OysteinAmundsen/toolbox/commit/d6704b41c3b0316419400ec1d31bdd1670d020ee))

## [3.12.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.11.1...grid-3.12.0) (2026-11-11)


### Features

* **server-side:** reload cached root blocks ([#646](https://github.com/OysteinAmundsen/toolbox/issues/646)) ([#648](https://github.com/OysteinAmundsen/toolbox/issues/648)) ([a0ac590](https://github.com/OysteinAmundsen/toolbox/commit/a0ac590614cc9f889e7967c066b38a64b08617e3))
* **visibility:** add opt-in column search ([#651](https://github.com/OysteinAmundsen/toolbox/issues/651)) ([#653](https://github.com/OysteinAmundsen/toolbox/issues/653)) ([ac161a2](https://github.com/OysteinAmundsen/toolbox/commit/ac161a297f077fa059a4f803e7435100bf3d5595))


### Bug Fixes

* **grid:** absolute aria-colcount/aria-colindex under column virtualization ([#642](https://github.com/OysteinAmundsen/toolbox/issues/642)) ([#654](https://github.com/OysteinAmundsen/toolbox/issues/654)) ([43294e1](https://github.com/OysteinAmundsen/toolbox/commit/43294e1f16b66cdd61745e2d5bcddd5cd7db27db))
* **server-side/filtering:** restore initial column-state filters before the first block request ([#647](https://github.com/OysteinAmundsen/toolbox/issues/647)) ([#650](https://github.com/OysteinAmundsen/toolbox/issues/650)) ([fb9a335](https://github.com/OysteinAmundsen/toolbox/commit/fb9a335a9100b25926c845234d0995c24aa0c95a))


### Performance Improvements

* **grid:** retain column-window cells during horizontal scrolling ([#645](https://github.com/OysteinAmundsen/toolbox/issues/645)) ([#655](https://github.com/OysteinAmundsen/toolbox/issues/655)) ([0698f78](https://github.com/OysteinAmundsen/toolbox/commit/0698f78fe933bcf9bdf4148601bf5e766b62b43c))

## [3.11.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.11.0...grid-3.11.1) (2026-11-08)


### Bug Fixes

* **clipboard/grouping-columns/reorder-columns/visibility:** escape data-derived field selectors ([#620](https://github.com/OysteinAmundsen/toolbox/issues/620)) ([#632](https://github.com/OysteinAmundsen/toolbox/issues/632)) ([8e72eab](https://github.com/OysteinAmundsen/toolbox/commit/8e72eab0c977ce80c7bb3254fe613c50cbff7fc7))
* **filtering/pivot:** apply filters on pivot columns to the aggregated pivot rows ([#622](https://github.com/OysteinAmundsen/toolbox/issues/622)) ([#636](https://github.com/OysteinAmundsen/toolbox/issues/636)) ([a76c8aa](https://github.com/OysteinAmundsen/toolbox/commit/a76c8aa209a6ff38d8f32d102b52144060315b95))
* **grid/clipboard/editing/selection:** keep selection, focus and editing on their columns when ColumnVirtualization scrolls ([#633](https://github.com/OysteinAmundsen/toolbox/issues/633), [#640](https://github.com/OysteinAmundsen/toolbox/issues/640)) ([#644](https://github.com/OysteinAmundsen/toolbox/issues/644)) ([2bf0f82](https://github.com/OysteinAmundsen/toolbox/commit/2bf0f829533868ea6d969fb0654b0d49112f228b))
* **grid/pivot:** rebuild pivot columns when row data changes the column keys ([#608](https://github.com/OysteinAmundsen/toolbox/issues/608)) ([#623](https://github.com/OysteinAmundsen/toolbox/issues/623)) ([21e03c5](https://github.com/OysteinAmundsen/toolbox/commit/21e03c591f401de338b5bad3443c2c1188a579c5))
* **grid:** align last column's resize indicator line with its header bar ([#597](https://github.com/OysteinAmundsen/toolbox/issues/597)) ([#600](https://github.com/OysteinAmundsen/toolbox/issues/600)) ([d104816](https://github.com/OysteinAmundsen/toolbox/commit/d104816c62bd98e419443d02b75d4f80cbafadc7))
* **grid:** core feeds the rendered column window back into processcolumns columnvirtualization ([#603](https://github.com/OysteinAmundsen/toolbox/issues/603)) ([#607](https://github.com/OysteinAmundsen/toolbox/issues/607)) ([7686026](https://github.com/OysteinAmundsen/toolbox/commit/76860266904f6a16f89f24aade7f8be9a2aa655a))
* **grid:** keep runtime column positions when re-merging columns with an explicit order ([#629](https://github.com/OysteinAmundsen/toolbox/issues/629)) ([#639](https://github.com/OysteinAmundsen/toolbox/issues/639)) ([5c9399a](https://github.com/OysteinAmundsen/toolbox/commit/5c9399a6b78cfd4fc9b59bfe4ae11610ee746930))
* **grid:** skip utility columns in plugin-property validation ([#626](https://github.com/OysteinAmundsen/toolbox/issues/626)) ([#638](https://github.com/OysteinAmundsen/toolbox/issues/638)) ([52eda14](https://github.com/OysteinAmundsen/toolbox/commit/52eda14b6460fbbcbba4f92f6a66f1445ab13064))
* **pinned-columns:** compose same-tick setPinPosition calls ([#618](https://github.com/OysteinAmundsen/toolbox/issues/618)) ([#628](https://github.com/OysteinAmundsen/toolbox/issues/628)) ([cf2132b](https://github.com/OysteinAmundsen/toolbox/commit/cf2132bab78499bcfff42dec3ffd00f31fd0dc69))
* **pinned-columns:** re-sync unpin snapshot when the column set changes ([#615](https://github.com/OysteinAmundsen/toolbox/issues/615)) ([#625](https://github.com/OysteinAmundsen/toolbox/issues/625)) ([a060c11](https://github.com/OysteinAmundsen/toolbox/commit/a060c1190e6dcf6d4e1cd998f7efbd2fcec8213a))
* **pinned-columns:** replay sticky offsets only for the column's current side ([#619](https://github.com/OysteinAmundsen/toolbox/issues/619), [#621](https://github.com/OysteinAmundsen/toolbox/issues/621)) ([#630](https://github.com/OysteinAmundsen/toolbox/issues/630)) ([acf4938](https://github.com/OysteinAmundsen/toolbox/commit/acf4938b1af7729dbfb0423b7caa842f00a23a36))
* **pinned-columns:** unpin legacy meta.pinned columns and restore config pins to their declared slot ([#624](https://github.com/OysteinAmundsen/toolbox/issues/624)) ([#637](https://github.com/OysteinAmundsen/toolbox/issues/637)) ([9ac9f42](https://github.com/OysteinAmundsen/toolbox/commit/9ac9f42571959e4a5369672e0e63f9e07c7c51f7))
* **pivot/master-detail/row-drag-drop:** omit utility columns while pivoting regardless of plugin order ([#616](https://github.com/OysteinAmundsen/toolbox/issues/616)) ([#627](https://github.com/OysteinAmundsen/toolbox/issues/627)) ([ef995ba](https://github.com/OysteinAmundsen/toolbox/commit/ef995bad12c06894bdbfddadb0cf07df0273568a))
* **pivot:** keep hidden state and width of pivot columns across COLUMNS passes ([#609](https://github.com/OysteinAmundsen/toolbox/issues/609)) ([#614](https://github.com/OysteinAmundsen/toolbox/issues/614)) ([420723a](https://github.com/OysteinAmundsen/toolbox/commit/420723a5bc8331db095bcad1580d8a39788a2888))
* **pivot:** keep pinned state on pivot columns across COLUMNS passes ([#613](https://github.com/OysteinAmundsen/toolbox/issues/613)) ([#617](https://github.com/OysteinAmundsen/toolbox/issues/617)) ([e7feabb](https://github.com/OysteinAmundsen/toolbox/commit/e7feabb087af2a8be507e6a9b2b7bfaf632a7f82))
* **pivot:** keep sticky class on grand-total footer across re-renders ([#634](https://github.com/OysteinAmundsen/toolbox/issues/634)) ([#643](https://github.com/OysteinAmundsen/toolbox/issues/643)) ([dcc50fc](https://github.com/OysteinAmundsen/toolbox/commit/dcc50fcd7ada263eeaf013ccd4bbed42be2a666e))
* **pivot:** rebuild columns on runtime layout changes and restore source columns on disable ([#605](https://github.com/OysteinAmundsen/toolbox/issues/605)) ([#610](https://github.com/OysteinAmundsen/toolbox/issues/610)) ([20c30ec](https://github.com/OysteinAmundsen/toolbox/commit/20c30ec2cb844e24300f64d1cebf1b1e201e68be))

## [3.11.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.10.3...grid-3.11.0) (2026-11-02)


### Features

* **context-menu:** support group headers via labelled separators ([#595](https://github.com/OysteinAmundsen/toolbox/issues/595)) ([#596](https://github.com/OysteinAmundsen/toolbox/issues/596)) ([fde8258](https://github.com/OysteinAmundsen/toolbox/commit/fde8258431fa15bc0b2f4e4909fef14d0db4474a))


### Bug Fixes

* **editing:** route template editors through the shared host keydown path and seed via setInputValue ([#578](https://github.com/OysteinAmundsen/toolbox/issues/578)) ([4c4d0a0](https://github.com/OysteinAmundsen/toolbox/commit/4c4d0a0ea07c037292e0f0b9a44725498b56859b))
* **grid/clipboard/selection:** scope selection paint to own rows, honor quoteStrings/escapeFormulas on copy ([#581](https://github.com/OysteinAmundsen/toolbox/issues/581)) ([#582](https://github.com/OysteinAmundsen/toolbox/issues/582)) ([3531022](https://github.com/OysteinAmundsen/toolbox/commit/3531022ac2a27ec94ad0cf8855978ed671ecc23a))
* **grid/context-menu/row-drag-drop/tooltip:** ignore delegated events that originate in a nested grid ([#585](https://github.com/OysteinAmundsen/toolbox/issues/585)) ([#589](https://github.com/OysteinAmundsen/toolbox/issues/589)) ([fe14ac4](https://github.com/OysteinAmundsen/toolbox/commit/fe14ac4059fd7e967b993f8facdae3d5f04aed8e))
* **grid/row-drag-drop:** scope focus and row queries to own rows so nested grids are untouched ([#581](https://github.com/OysteinAmundsen/toolbox/issues/581)) ([#584](https://github.com/OysteinAmundsen/toolbox/issues/584)) ([3787a04](https://github.com/OysteinAmundsen/toolbox/commit/3787a04da4087bd6f7be4f0b23b90d5aee2bcc70))
* **grid:** include header rows in aria-rowcount so it never trails aria-rowindex ([#586](https://github.com/OysteinAmundsen/toolbox/issues/586)) ([#590](https://github.com/OysteinAmundsen/toolbox/issues/590)) ([616499a](https://github.com/OysteinAmundsen/toolbox/commit/616499a2c325778de6e77d165c3d2790f9389da5))
* **grid:** keep aria-rowindex in sync with column-group header rows ([#583](https://github.com/OysteinAmundsen/toolbox/issues/583)) ([#587](https://github.com/OysteinAmundsen/toolbox/issues/587)) ([5ae8d04](https://github.com/OysteinAmundsen/toolbox/commit/5ae8d04d5101a3ae484049b48dcb59417eda3432))
* **responsive:** scope card styles to owning grid ([#591](https://github.com/OysteinAmundsen/toolbox/issues/591)) ([#592](https://github.com/OysteinAmundsen/toolbox/issues/592)) ([cc8348c](https://github.com/OysteinAmundsen/toolbox/commit/cc8348ca2a872c0f1355cff81472c27941a91fac))
* **server-side:** gate loading idle on in-flight blocks, clear debounce on purge, dedupe fetch/discard paths ([#579](https://github.com/OysteinAmundsen/toolbox/issues/579)) ([fcd606f](https://github.com/OysteinAmundsen/toolbox/commit/fcd606fa2e87a8315e568fd27a400c279579e384))


### Performance Improvements

* **grid:** trim core bundle - real browser floor for CSS, terser passes, dedupes ([2205030](https://github.com/OysteinAmundsen/toolbox/commit/22050307b09e2c1a946eb49a2767543d38a5ad87)), closes [#588](https://github.com/OysteinAmundsen/toolbox/issues/588)

## [3.10.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.10.2...grid-3.10.3) (2026-10-28)


### Bug Fixes

* **shell:** honor configured tool panel width ([#575](https://github.com/OysteinAmundsen/toolbox/issues/575)) ([#576](https://github.com/OysteinAmundsen/toolbox/issues/576)) ([f574431](https://github.com/OysteinAmundsen/toolbox/commit/f57443136924873fad330a70cc23c6409aff91d6))

## [3.10.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.10.1...grid-3.10.2) (2026-10-26)


### Bug Fixes

* **editing/hierarchy:** keep nested tree row edit alive across re-renders ([#570](https://github.com/OysteinAmundsen/toolbox/issues/570)) ([#571](https://github.com/OysteinAmundsen/toolbox/issues/571)) ([8a41f78](https://github.com/OysteinAmundsen/toolbox/commit/8a41f78f0fb340a3c7794cd4dfcad64eb1ae247d))
* **grid/editing:** keep uncommitted row-edit draft when the edit row moves to another index ([#572](https://github.com/OysteinAmundsen/toolbox/issues/572)) ([#574](https://github.com/OysteinAmundsen/toolbox/issues/574)) ([07478a5](https://github.com/OysteinAmundsen/toolbox/commit/07478a5f93532c543acf2a4abd362569e2877b83))

## [3.10.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.10.0...grid-3.10.1) (2026-10-23)


### Bug Fixes

* **editing:** commit blur-commit editors when row is closed with Enter ([#557](https://github.com/OysteinAmundsen/toolbox/issues/557)) ([#560](https://github.com/OysteinAmundsen/toolbox/issues/560)) ([f30ef89](https://github.com/OysteinAmundsen/toolbox/commit/f30ef896874b26014ebd7c22ab4534bf5245e484))
* **editing:** keep focus in clicked editor of the row already in edit ([#559](https://github.com/OysteinAmundsen/toolbox/issues/559)) ([#564](https://github.com/OysteinAmundsen/toolbox/issues/564)) ([2ca0261](https://github.com/OysteinAmundsen/toolbox/commit/2ca0261b63dff86ccaed9e010b4089f091f92243))
* **editing:** let Escape close an open ARIA combobox popup before cancelling the row edit ([#558](https://github.com/OysteinAmundsen/toolbox/issues/558)) ([#562](https://github.com/OysteinAmundsen/toolbox/issues/562)) ([db90ba2](https://github.com/OysteinAmundsen/toolbox/commit/db90ba2c0c5af10ee9f61edf445f5f28ce3ca7b4))
* **grid/editing/grouping-rows/master-detail/tree:** structural toggle clicks never start a row edit ([#565](https://github.com/OysteinAmundsen/toolbox/issues/565)) ([#567](https://github.com/OysteinAmundsen/toolbox/issues/567)) ([b93ae8e](https://github.com/OysteinAmundsen/toolbox/commit/b93ae8eec004cd16c4d6fd01d40f283b135ef49d))
* **grid/grouping-rows/master-detail/tree:** double-clicking an expand toggle toggles twice, not three times ([#568](https://github.com/OysteinAmundsen/toolbox/issues/568)) ([#569](https://github.com/OysteinAmundsen/toolbox/issues/569)) ([0bf4222](https://github.com/OysteinAmundsen/toolbox/commit/0bf42224be64edf3c97cb1ed0e7f411a9146a02b))
* **undo-redo/grid-angular/grid-react/grid-vue:** emit undo/redo from programmatic calls and add history-change event ([#563](https://github.com/OysteinAmundsen/toolbox/issues/563)) ([#566](https://github.com/OysteinAmundsen/toolbox/issues/566)) ([1aacb63](https://github.com/OysteinAmundsen/toolbox/commit/1aacb63023c94deef5b160deafcb50e1e6b5b4c3))

## [3.10.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.9.2...grid-3.10.0) (2026-10-23)


### Features

* **filtering/pivot:** format set-filter values with their row and accept { value, label } from valuesHandler ([#548](https://github.com/OysteinAmundsen/toolbox/issues/548)) ([#553](https://github.com/OysteinAmundsen/toolbox/issues/553)) ([25bf813](https://github.com/OysteinAmundsen/toolbox/commit/25bf813a415989e96685cf59d860015c515e7855))


### Bug Fixes

* **editing:** map nullable select blank sentinel to null on row close ([#547](https://github.com/OysteinAmundsen/toolbox/issues/547)) ([#552](https://github.com/OysteinAmundsen/toolbox/issues/552)) ([8f68af1](https://github.com/OysteinAmundsen/toolbox/commit/8f68af15a9a6a30927f6bb30315cc4b70226a3a7))
* **editing:** push external updates into open editors via setInputValue so multi-select keeps its selection ([#555](https://github.com/OysteinAmundsen/toolbox/issues/555)) ([#556](https://github.com/OysteinAmundsen/toolbox/issues/556)) ([6140f9e](https://github.com/OysteinAmundsen/toolbox/commit/6140f9e55b2ad9b01991fb73c624d4a98d399d84))
* **editing:** read the full multi-select selection and compare as a set on row close ([#551](https://github.com/OysteinAmundsen/toolbox/issues/551)) ([#554](https://github.com/OysteinAmundsen/toolbox/issues/554)) ([11c0ce7](https://github.com/OysteinAmundsen/toolbox/commit/11c0ce77e6ed46005e93e70840b588b4e5fa423f))
* **grid/grouping-rows/master-detail/pivot/selection/tree:** let form fields keep Space instead of toggling rows ([#546](https://github.com/OysteinAmundsen/toolbox/issues/546)) ([#549](https://github.com/OysteinAmundsen/toolbox/issues/549)) ([bad793b](https://github.com/OysteinAmundsen/toolbox/commit/bad793b9eaf95d35d79ece14048d16fe37bcee39))

## [3.9.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.9.1...grid-3.9.2) (2026-10-22)


### Bug Fixes

* **filtering/server-side:** stop re-filtering server results and refresh stale filter cache on block load ([#520](https://github.com/OysteinAmundsen/toolbox/issues/520)) ([#522](https://github.com/OysteinAmundsen/toolbox/issues/522)) ([bda5c42](https://github.com/OysteinAmundsen/toolbox/commit/bda5c4223d5109a3710ca1a9f0a5bf0db67ca64d))
* **grid/editing/undo-redo:** resolve undo/redo actions by row id ([#526](https://github.com/OysteinAmundsen/toolbox/issues/526)) ([#529](https://github.com/OysteinAmundsen/toolbox/issues/529)) ([e383edb](https://github.com/OysteinAmundsen/toolbox/commit/e383edb89768783e4c6192566dc1776dfc44c862))
* **grouping-rows/master-detail:** release loading state and emit load-error events when getChildRows fails ([#531](https://github.com/OysteinAmundsen/toolbox/issues/531)) ([#533](https://github.com/OysteinAmundsen/toolbox/issues/533)) ([b0bb93b](https://github.com/OysteinAmundsen/toolbox/commit/b0bb93bd5ab6878fda986434db4abe89a2bd2334))
* **grouping-rows/server-side:** merge ServerSide group-definition blocks by node index and load groups past the first block ([#538](https://github.com/OysteinAmundsen/toolbox/issues/538)) ([#540](https://github.com/OysteinAmundsen/toolbox/issues/540)) ([b9374e1](https://github.com/OysteinAmundsen/toolbox/commit/b9374e12ce56b0f942c1f083a85bbcec27c41b0d))
* **grouping-rows:** fetch ServerSide group rows for defaultExpanded/expandAll()/expand() ([#534](https://github.com/OysteinAmundsen/toolbox/issues/534)) ([#537](https://github.com/OysteinAmundsen/toolbox/issues/537)) ([c6d465b](https://github.com/OysteinAmundsen/toolbox/commit/c6d465b5d19a6d3bdd459f01be7f84517a539d39))
* **master-detail:** fetch ServerSide detail data on programmatic expand()/toggle()/expandAll() ([#532](https://github.com/OysteinAmundsen/toolbox/issues/532)) ([#536](https://github.com/OysteinAmundsen/toolbox/issues/536)) ([bfea041](https://github.com/OysteinAmundsen/toolbox/commit/bfea041e0db4263deeb0cbf886498e7d1dd5c0a3))
* **master-detail:** skip ServerSide loading placeholders and keep expandAll() active for rows that load later ([#535](https://github.com/OysteinAmundsen/toolbox/issues/535)) ([#539](https://github.com/OysteinAmundsen/toolbox/issues/539)) ([78c1bf0](https://github.com/OysteinAmundsen/toolbox/commit/78c1bf04556e84a0246b4de64f4b8af2b2f65ac4))
* **multi-sort/server-side:** honor sortMode 'server' and stop mutating consumer rows ([#521](https://github.com/OysteinAmundsen/toolbox/issues/521)) ([#525](https://github.com/OysteinAmundsen/toolbox/issues/525)) ([e215cf4](https://github.com/OysteinAmundsen/toolbox/commit/e215cf4465c59ea2ac4bb1141c58e29b52a732aa))
* **selection/context-menu:** make getSelectedRowIndices mode-aware so context menu selectedRows covers range/cell selection ([#541](https://github.com/OysteinAmundsen/toolbox/issues/541)) ([#543](https://github.com/OysteinAmundsen/toolbox/issues/543)) ([79a2cd3](https://github.com/OysteinAmundsen/toolbox/commit/79a2cd396c66813b4a86f65400f78188ee6facee))
* **tree:** keep ServerSide order under sortMode 'server' ([#524](https://github.com/OysteinAmundsen/toolbox/issues/524)) ([#528](https://github.com/OysteinAmundsen/toolbox/issues/528)) ([4b6f590](https://github.com/OysteinAmundsen/toolbox/commit/4b6f590fa69140f5159dd072cf35bf0fd62fc70a))
* **tree:** re-fetch lazy children of expanded nodes after their rows are replaced ([#527](https://github.com/OysteinAmundsen/toolbox/issues/527)) ([#530](https://github.com/OysteinAmundsen/toolbox/issues/530)) ([82b42b5](https://github.com/OysteinAmundsen/toolbox/commit/82b42b5ddee5dc659fb962f76dc158ebf96a3a47))

## [3.9.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.9.0...grid-3.9.1) (2026-10-19)


### Bug Fixes

* **grid/pinned-columns:** keep pinned columns at the edge when a column is hidden ([#512](https://github.com/OysteinAmundsen/toolbox/issues/512)) ([#516](https://github.com/OysteinAmundsen/toolbox/issues/516)) ([b01a8b0](https://github.com/OysteinAmundsen/toolbox/commit/b01a8b0e8e0e80bfeef9bfb3bda0c669a5f54a96))
* **grid/server-side:** render loading placeholders with core row-loading state and hide them from consumer callbacks ([#508](https://github.com/OysteinAmundsen/toolbox/issues/508)) ([#511](https://github.com/OysteinAmundsen/toolbox/issues/511)) ([cb71d05](https://github.com/OysteinAmundsen/toolbox/commit/cb71d055e41a7d24de571fb72c0e40d683df1d57))
* **grid:** honor loadingRenderer for cell loading ([#515](https://github.com/OysteinAmundsen/toolbox/issues/515)) ([#518](https://github.com/OysteinAmundsen/toolbox/issues/518)) ([6420531](https://github.com/OysteinAmundsen/toolbox/commit/64205315f6da75f3625ddd766e8b567735ad020d))
* **grid:** measure rendered rows by aria-rowindex so auto-measured row heights are cached ([#513](https://github.com/OysteinAmundsen/toolbox/issues/513)) ([#517](https://github.com/OysteinAmundsen/toolbox/issues/517)) ([8a47343](https://github.com/OysteinAmundsen/toolbox/commit/8a4734329fe5bb0086e4391545ac457be304d7f1))
* **server-side:** fill viewport taller than one block after initial render ([#507](https://github.com/OysteinAmundsen/toolbox/issues/507)) ([#509](https://github.com/OysteinAmundsen/toolbox/issues/509)) ([bac5cc3](https://github.com/OysteinAmundsen/toolbox/commit/bac5cc3ac1ff0080f8c2430b18ca875793266741))
* **tree:** preserve custom renderers in decorated tree column ([#514](https://github.com/OysteinAmundsen/toolbox/issues/514)) ([99d2009](https://github.com/OysteinAmundsen/toolbox/commit/99d2009b3fc0fb49ced2f7bbf5cd7f56fc3be115))

## [3.9.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.8.3...grid-3.9.0) (2026-10-07)


### Features

* **hierarchy:** compose Tree and GroupingRows through a shared row hierarchy ([#504](https://github.com/OysteinAmundsen/toolbox/issues/504)) ([#506](https://github.com/OysteinAmundsen/toolbox/issues/506)) ([5c94b76](https://github.com/OysteinAmundsen/toolbox/commit/5c94b76103a7e74c7b96fea6c22e63f2054460a7))


### Enhancements

* **selection:** adjust checkbox column insertion for left-pinned columns ([46e5bd0](https://github.com/OysteinAmundsen/toolbox/commit/46e5bd0767a17e783cbe9bfa513f752eddcb5d6a))

## [3.8.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.8.2...grid-3.8.3) (2026-09-30)


### Bug Fixes

* **clipboard:** honor array selection modes via activeAxis for paste/copy ([#488](https://github.com/OysteinAmundsen/toolbox/issues/488)) ([#500](https://github.com/OysteinAmundsen/toolbox/issues/500)) ([595d43a](https://github.com/OysteinAmundsen/toolbox/commit/595d43aa4288269353b288b3bfe31157246ff830))
* **editing:** ignore modified Space when toggling boolean cells ([#490](https://github.com/OysteinAmundsen/toolbox/issues/490)) ([#498](https://github.com/OysteinAmundsen/toolbox/issues/498)) ([78acbb9](https://github.com/OysteinAmundsen/toolbox/commit/78acbb981dbfcd20bb71df854613391e2ad22d68))
* **grid-angular/grid-react/grid-vue:** delegate selectAll to SelectionPlugin and resolve array modes ([#489](https://github.com/OysteinAmundsen/toolbox/issues/489)) ([#497](https://github.com/OysteinAmundsen/toolbox/issues/497)) ([8d41b8c](https://github.com/OysteinAmundsen/toolbox/commit/8d41b8c697db04266da93f60c00776e0b627241c))
* **row-drag-drop:** accept Alt+↑/↓ for keyboard reorder, deprecate Ctrl ([#491](https://github.com/OysteinAmundsen/toolbox/issues/491)) ([#499](https://github.com/OysteinAmundsen/toolbox/issues/499)) ([c10f419](https://github.com/OysteinAmundsen/toolbox/commit/c10f419a88b0ca5ea16267f90d954f16381790f0))
* **tooltip:** forward wheel from popover so it no longer blocks grid scrolling ([5d7a3fe](https://github.com/OysteinAmundsen/toolbox/commit/5d7a3fe4056ea77004deb523e2d808da446ea295))


### Enhancements

* **grid:** Ctrl/Cmd+Up/Down jumps to first/last row, reusing Ctrl+Home/End logic ([#493](https://github.com/OysteinAmundsen/toolbox/issues/493)) ([#501](https://github.com/OysteinAmundsen/toolbox/issues/501)) ([68cc1ac](https://github.com/OysteinAmundsen/toolbox/commit/68cc1acb72eef03e109e46231cb5ea74ea966245))
* **selection:** APG Shift+Space / Ctrl+Space row & column selection in range mode ([#492](https://github.com/OysteinAmundsen/toolbox/issues/492)) ([#502](https://github.com/OysteinAmundsen/toolbox/issues/502)) ([6033304](https://github.com/OysteinAmundsen/toolbox/commit/603330429587ec54bd6683940a7b92694515d1e1))


### Performance Improvements

* **grouping-rows/tree:** single-pass afterRender with compare-before-write ARIA updates ([#495](https://github.com/OysteinAmundsen/toolbox/issues/495)) ([58127da](https://github.com/OysteinAmundsen/toolbox/commit/58127da79189c7039278d74d9657913a6efec8f8))

## [3.8.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.8.1...grid-3.8.2) (2026-09-18)


### Bug Fixes

* **grid:** preserve plugin column order with hidden columns ([#483](https://github.com/OysteinAmundsen/toolbox/issues/483)) ([9677138](https://github.com/OysteinAmundsen/toolbox/commit/9677138edc1f81b56af4637c2a5ad2c6064c0dbe)), closes [#482](https://github.com/OysteinAmundsen/toolbox/issues/482)

## [3.8.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.8.0...grid-3.8.1) (2026-09-17)


### Bug Fixes

* **grid:** honor numeric rowHeight alongside getRowHeight plugins ([#479](https://github.com/OysteinAmundsen/toolbox/issues/479)) ([#480](https://github.com/OysteinAmundsen/toolbox/issues/480)) ([996f3f5](https://github.com/OysteinAmundsen/toolbox/commit/996f3f5d947efb79774117f5c2b6e53bac258295))

## [3.8.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.7.1...grid-3.8.0) (2026-09-09)


### Features

* **grid:** allow any column property in typeDefaults ([#476](https://github.com/OysteinAmundsen/toolbox/issues/476)) ([96057a0](https://github.com/OysteinAmundsen/toolbox/commit/96057a0922b937f3d985003eeef29e05bf3cc874))


### Bug Fixes

* **grid:** apply rowClass to plugin-rendered rows ([69f3ffc](https://github.com/OysteinAmundsen/toolbox/commit/69f3ffc9ad47c7e70dd514852a8c04904288887d))

## [3.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.7.0...grid-3.7.1) (2026-09-07)


### Bug Fixes

* **grid:** re-arm deferred base-height latch when rows render late ([84ac147](https://github.com/OysteinAmundsen/toolbox/commit/84ac1471ba166e5fe45ca33956c21aa0907e4a4c))

## [3.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.6.0...grid-3.7.0) (2026-09-03)


### Features

* **responsive:** drive card/table layout switch with element-scoped view transitions ([#470](https://github.com/OysteinAmundsen/toolbox/issues/470)) ([ab07a62](https://github.com/OysteinAmundsen/toolbox/commit/ab07a62ed16c029ac171c74cf3423a8a22c3c8cf))


### Bug Fixes

* bring every shipped theme to WCAG AA contrast ([#472](https://github.com/OysteinAmundsen/toolbox/issues/472)) ([26a34d2](https://github.com/OysteinAmundsen/toolbox/commit/26a34d2e452ebcc0783b38cf676621f06c20913d))

## [3.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.5.3...grid-3.6.0) (2026-08-31)


### Features

* **grid/sticky-rows/tooltip:** WCAG 2.2 SC 1.4.13 + 2.4.11 conformance ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([c1d61aa](https://github.com/OysteinAmundsen/toolbox/commit/c1d61aafeb0dc47a96d4aac2c64ff1fd650dc023))
* implement click-only column and row move controls for WCAG 2.2 compliance ([1fe1b71](https://github.com/OysteinAmundsen/toolbox/commit/1fe1b717a78229afcd479d3ff342e62da3ef625d))
* **pivot:** add a click-only move menu to pivot field chips ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([51f8a78](https://github.com/OysteinAmundsen/toolbox/commit/51f8a78275b0232cc6a2e1466c635fc5598cff4d))
* **reorder-columns:** add a click-only move menu to group headers ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([ce20506](https://github.com/OysteinAmundsen/toolbox/commit/ce20506c09bbf7e9d428877fe41b8babb05ab7d6))
* **selection:** add single-pointer alternatives to range drag ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([7fb2a4a](https://github.com/OysteinAmundsen/toolbox/commit/7fb2a4a094e32285ec7d4c467825f08c0c1a5fb8))
* **shell:** add a click-only size menu to the tool-panel splitter ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([0d400c1](https://github.com/OysteinAmundsen/toolbox/commit/0d400c102a6dd49986e48bdbf27f67baea4045f7))
* **visibility:** add a click-only move menu to the column panel ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([88c7fa9](https://github.com/OysteinAmundsen/toolbox/commit/88c7fa96ff393bde161ac3a78f094643c2fef660))


### Bug Fixes

* **editing:** name editors and expose validation errors to assistive tech ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([e86fe1e](https://github.com/OysteinAmundsen/toolbox/commit/e86fe1e40203d08bba2cad576ea3d424fc0596f9))
* **grid/filtering/grouping-rows/master-detail/pivot/row-drag-drop/selection/shell/tree:** meet SC 2.5.8 target size on every pointer ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([8f78f22](https://github.com/OysteinAmundsen/toolbox/commit/8f78f22e82ffdded7b6d485c5cad711a4cd53f57))
* **grid/server-side/tree:** rebuild the row model for claimed blocks and decorate the tree column for async rows ([d34a034](https://github.com/OysteinAmundsen/toolbox/commit/d34a034295018f0094fdbb3fb25c590d04b1f97b))
* **grid/shell:** clamp the tool panel and reveal ellipsised cell text ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([39a015c](https://github.com/OysteinAmundsen/toolbox/commit/39a015c4da4f28ea2b966cf6898c89398575abec))
* **tooltip:** prefer above placement and bind focus keydown on the grid host ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([ba01ff0](https://github.com/OysteinAmundsen/toolbox/commit/ba01ff0bf1c67dba8b410f92a32d5c874ab6aab6))


### Performance Improvements

* **grid:** measure cell truncation once per pointer entry ([#449](https://github.com/OysteinAmundsen/toolbox/issues/449)) ([71c2a87](https://github.com/OysteinAmundsen/toolbox/commit/71c2a8701c89619293fa0bfa79f845d225945d1a))
* **grid:** performance enhancements ([c9e1008](https://github.com/OysteinAmundsen/toolbox/commit/c9e1008ccf4785ca6621a6491a1b3ebe9d08f23c))

## [3.5.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.5.2...grid-3.5.3) (2026-08-24)


### Bug Fixes

* **grid:** verify viewport geometry after force refresh to recover a short spacer ([#462](https://github.com/OysteinAmundsen/toolbox/issues/462)) ([1210800](https://github.com/OysteinAmundsen/toolbox/commit/121080093bbbe6207ef78d6f6c839f7925cf98c6))

## [3.5.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.5.1...grid-3.5.2) (2026-08-20)


### Bug Fixes

* **grid:** preserve scroll offset on bypass-mode force refresh ([#460](https://github.com/OysteinAmundsen/toolbox/issues/460)) ([b739dd0](https://github.com/OysteinAmundsen/toolbox/commit/b739dd0ab7576e176343df08c916273b0cbac6ec))

## [3.5.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.5.0...grid-3.5.1) (2026-08-19)


### Bug Fixes

* **grid:** copy every range of a multi-range selection ([#453](https://github.com/OysteinAmundsen/toolbox/issues/453)) ([#457](https://github.com/OysteinAmundsen/toolbox/issues/457)) ([3aaab6f](https://github.com/OysteinAmundsen/toolbox/commit/3aaab6fc474569c5a2f6f2db12ff4c7d70a77212))

## [3.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.4.0...grid-3.5.0) (2026-08-07)


### Features

* **grid:** add locale/t() i18n mechanism for built-in plugin UI ([4992d2c](https://github.com/OysteinAmundsen/toolbox/commit/4992d2c5f3bb151c4d4e86e7317e87c808353166))
* **grid:** add pointer-modality detection, touch-input guide and e2e scaffold ([#307](https://github.com/OysteinAmundsen/toolbox/issues/307)) ([155f83d](https://github.com/OysteinAmundsen/toolbox/commit/155f83dc1770b23374b857d693e5604a750fc2b5))
* **grid:** convert non-DnD mouse drags to pointer events ([#303](https://github.com/OysteinAmundsen/toolbox/issues/303)) ([f468204](https://github.com/OysteinAmundsen/toolbox/commit/f468204bfec30327a5efd41bc7fe84f7c1f28bc8))
* **grid:** route touch long-press to the context menu ([#306](https://github.com/OysteinAmundsen/toolbox/issues/306)) ([#446](https://github.com/OysteinAmundsen/toolbox/issues/446)) ([a7c8bfb](https://github.com/OysteinAmundsen/toolbox/commit/a7c8bfb88677267ece4b758f0bbdaeb1baf9bcfa))
* **grid:** touch hit-target sizing and coarse-pointer visible controls ([#443](https://github.com/OysteinAmundsen/toolbox/issues/443)) ([52e4d0c](https://github.com/OysteinAmundsen/toolbox/commit/52e4d0cb572332104d17afec31bf6a165631c326))
* **selection:** touch selection mode with corner range handles ([#304](https://github.com/OysteinAmundsen/toolbox/issues/304)) ([5e265eb](https://github.com/OysteinAmundsen/toolbox/commit/5e265eb22c88761f9be5aaf631a42b394e018d72))


### Bug Fixes

* **context-menu:** open menu for synthesised contextmenu events ([#302](https://github.com/OysteinAmundsen/toolbox/issues/302)) ([65ca12e](https://github.com/OysteinAmundsen/toolbox/commit/65ca12e2636380121d60efc87fe1cf39dea483fc))
* **grid:** sanitize all renderer output and neutralise CSV/clipboard formula injection ([47fe586](https://github.com/OysteinAmundsen/toolbox/commit/47fe586f5aa5c898d13f7677337c455eb9cc2b4b))
* **grid:** show range handles for tap-created touch ranges ([fd7a7bc](https://github.com/OysteinAmundsen/toolbox/commit/fd7a7bc07de1281258e6f8b62407e52512dc91da))

## [3.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.3.1...grid-3.4.0) (2026-07-27)


### Features

* **adapters:** surface baselines-captured in all adapters, add React/Vue event drift guards, deprecate phantom tree-load events ([e8a2be2](https://github.com/OysteinAmundsen/toolbox/commit/e8a2be2bd83a671be00c883d99b7a9fbeaba4ba2))
* **tree:** implement async lazy child loading via loadChildren ([50bff2d](https://github.com/OysteinAmundsen/toolbox/commit/50bff2d08f9425285504bb713611690013c49f41))


### Bug Fixes

* **grid:** lazy-tree queries, nested dotted paths, and hot-path reader precompilation ([381462c](https://github.com/OysteinAmundsen/toolbox/commit/381462cb7f5a4ef4d114a94d3b269d1d520ae00e))
* **grid:** resolve remaining nested-path cell reads and restore the sort fast path ([6d9a220](https://github.com/OysteinAmundsen/toolbox/commit/6d9a220b07acca09ce27842a13ff8a56f4baba47))
* **grid:** sanitize loading/master-detail renderer HTML, fix resize disposal leaks, remove dead helpers ([712fc3a](https://github.com/OysteinAmundsen/toolbox/commit/712fc3a2a8c2806f5bde6cc1af83c2ee5f1a6f92))
* **sticky-rows:** keep stack-mode sticky rows rendered after a config rebuild ([d30cf5b](https://github.com/OysteinAmundsen/toolbox/commit/d30cf5bb9dac93b1ecd44be0f74b868e8b838c1d))

## [3.3.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.3.0...grid-3.3.1) (2026-07-23)


### Bug Fixes

* **grid/filtering:** render filter panel in top layer via Popover API for anchored positioning inside dialogs ([38d6f95](https://github.com/OysteinAmundsen/toolbox/commit/38d6f956ffc7d9c20963499dbf909fcbfbad6eb3))

## [3.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.2.1...grid-3.3.0) (2026-07-21)


### Features

* **grid:** make missing-plugin/dependency console hints match the user's config style (plugins vs features) ([67de6a0](https://github.com/OysteinAmundsen/toolbox/commit/67de6a035ae124363f72920d65e9f3c93c2632cf))
* **grid:** support nested dotted-path field access ([#438](https://github.com/OysteinAmundsen/toolbox/issues/438)) ([#439](https://github.com/OysteinAmundsen/toolbox/issues/439)) ([21a0a58](https://github.com/OysteinAmundsen/toolbox/commit/21a0a58572bfd3511496cd3d6ca2dc07532c1a15))


### Bug Fixes

* **adapters:** support optional tool panel title ([#430](https://github.com/OysteinAmundsen/toolbox/issues/430) follow-up) ([8c7c7ed](https://github.com/OysteinAmundsen/toolbox/commit/8c7c7ed8cf2a925dadfd5545a8f35a3de1072a21))
* **grid-angular:** enable OXC legacy decorators for vitest ([bc29434](https://github.com/OysteinAmundsen/toolbox/commit/bc29434f1bc24141d03a2dcc46c8863c21e1f0fe))
* **grid:** invalidate whole-row valueAccessor cache on in-place updates so off-field accessors re-render ([#436](https://github.com/OysteinAmundsen/toolbox/issues/436)) ([bb46ca6](https://github.com/OysteinAmundsen/toolbox/commit/bb46ca6a7544f16955777a2bce98d6957651843e))

## [3.2.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.2.0...grid-3.2.1) (2026-07-21)


### Bug Fixes

* **grid:** update filtered-out rows via updateRow(s) and warn instead of throwing TBW041 ([#434](https://github.com/OysteinAmundsen/toolbox/issues/434)) ([636a287](https://github.com/OysteinAmundsen/toolbox/commit/636a287e95a4ea9866ca385c04019f7d400770c0))

## [3.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.1.0...grid-3.2.0) (2026-07-20)


### Features

* **grid:** implement smart row diffing for efficient updates across Angular, React, and Vue adapters ([#432](https://github.com/OysteinAmundsen/toolbox/issues/432)) ([db48de7](https://github.com/OysteinAmundsen/toolbox/commit/db48de7aa50076e4ad5475e2c4090213346df944))

## [3.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.1...grid-3.1.0) (2026-07-17)


### Features

* **shell:** make tool panel title optional ([#430](https://github.com/OysteinAmundsen/toolbox/issues/430)) ([f05ffc7](https://github.com/OysteinAmundsen/toolbox/commit/f05ffc703bdf8f613f83c6a946e1698380029cba))

## [3.0.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.0...grid-3.0.1) (2026-07-15)


### Bug Fixes

* **grid:** preserve light-dark() in built CSS (exclude lightningcss LightDark lowering) ([916b7b7](https://github.com/OysteinAmundsen/toolbox/commit/916b7b720681e70c2eecb68dab2998b1c3679008))

## [3.0.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.17.5...grid-3.0.0) (2026-07-14)

### ⚠ BREAKING CHANGES

- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400))

### Features

- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400)) ([c6fafe7](https://github.com/OysteinAmundsen/toolbox/commit/c6fafe73d4450c7aa57a58869da3b369e709bd43))
- **grid:** move column shorthand parser into core, wire into light-DOM config ([#276](https://github.com/OysteinAmundsen/toolbox/issues/276)) ([#414](https://github.com/OysteinAmundsen/toolbox/issues/414)) ([333233a](https://github.com/OysteinAmundsen/toolbox/commit/333233aa6839d95a4339fc8767099d91e9414bad))
- **grid:** support declarative tbw-grid-type light-dom typeDefaults ([#275](https://github.com/OysteinAmundsen/toolbox/issues/275)) ([a13d7cb](https://github.com/OysteinAmundsen/toolbox/commit/a13d7cb22fa9cdef94d6375b3431b39befbc3c10))
- **grid/clipboard:** add fillSelection to tile clipboard source across a larger selection ([#418](https://github.com/OysteinAmundsen/toolbox/issues/418)) ([22ea287](https://github.com/OysteinAmundsen/toolbox/commit/22ea287ae93300d826b6ef07bbd68986c7199824))
- **grid:** route updateRow/updateRows through data plugins via commitCellValue ([#420](https://github.com/OysteinAmundsen/toolbox/issues/420)) ([a3efd48](https://github.com/OysteinAmundsen/toolbox/commit/a3efd48824dea16d6e67551e4424aeef0f17634d))
- **grid:** carry structured clipboard payload in text/html for cross-window paste ([1b161a1](https://github.com/OysteinAmundsen/toolbox/commit/1b161a1eb09d17b2ea0964656f9c9fdba4a75972))
- **clipboard:** add per-column onPaste guard/transform and 'paste' edit source ([47d0acf](https://github.com/OysteinAmundsen/toolbox/commit/47d0acf064851b1fdd4be8bfe1567ca08c88d45d))
- **clipboard:** expose sourceField on onPaste context for cross-column paste rejection ([e19bfff](https://github.com/OysteinAmundsen/toolbox/commit/e19bfff47d0ace73cecd51b9cdf5353bb8e049a4))

### Bug Fixes

- **grid:** honor column minWidth during drag resize and initial render ([#404](https://github.com/OysteinAmundsen/toolbox/issues/404)) ([fe6f104](https://github.com/OysteinAmundsen/toolbox/commit/fe6f104e92a880f401146914f27e90bf961edce2))
- **grid:** resolve copy target from selection anchor + fix stale cell attribute ([61e1a91](https://github.com/OysteinAmundsen/toolbox/commit/61e1a911cfeef6f62850564e6e4aff896388c202))
- **grid:** strip copied header on cross-column paste ([5621121](https://github.com/OysteinAmundsen/toolbox/commit/56211210396abefc47f56da589f1a8ffb9892490))
- **grid/editing:** prevent cell-commit re-entrancy from duplicating history or bypassing preventDefault ([7bca625](https://github.com/OysteinAmundsen/toolbox/commit/7bca625d97edecb0ca29d193c970b3a641cf0631))
- **security:** remove DOM/XSS sinks in clipboard payload and llm-markdown regex (code-scanning [#37](https://github.com/OysteinAmundsen/toolbox/issues/37), [#35](https://github.com/OysteinAmundsen/toolbox/issues/35)) ([a393a29](https://github.com/OysteinAmundsen/toolbox/commit/a393a296bc7859c1a46ffa68eacf292bd5555904))
- **grid/selection:** clear announce timer on detach to prevent post-teardown rAF error ([5d12a95](https://github.com/OysteinAmundsen/toolbox/commit/5d12a9551bdbf12c715fd2b7f66c6fc69620a5f7))
- **grid/selection:** retain range on right-click inside selection ([e882199](https://github.com/OysteinAmundsen/toolbox/commit/e8821995f5a80f8e2fb273f548dba97a25670f5d))
- **grid:** defer row-mode Enter to open native &lt;select&gt; popup instead of exiting edit ([6d7f9e0](https://github.com/OysteinAmundsen/toolbox/commit/6d7f9e0af58cb47a7877e30f6265b10ae0349c1e))

## [3.0.0-rc.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.0-rc.0...grid-3.0.0-rc.1) (2026-07-13)

### Features

- **clipboard:** add per-column onPaste guard/transform and 'paste' edit source ([47d0acf](https://github.com/OysteinAmundsen/toolbox/commit/47d0acf064851b1fdd4be8bfe1567ca08c88d45d))
- **clipboard:** expose sourceField on onPaste context for cross-column paste rejection ([e19bfff](https://github.com/OysteinAmundsen/toolbox/commit/e19bfff47d0ace73cecd51b9cdf5353bb8e049a4))

## [3.0.0-rc.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.0-beta.4...grid-3.0.0-rc.0) (2026-07-13)

### Bug Fixes

- **grid/selection:** clear announce timer on detach to prevent post-teardown rAF error ([5d12a95](https://github.com/OysteinAmundsen/toolbox/commit/5d12a9551bdbf12c715fd2b7f66c6fc69620a5f7))
- **grid/selection:** retain range on right-click inside selection ([e882199](https://github.com/OysteinAmundsen/toolbox/commit/e8821995f5a80f8e2fb273f548dba97a25670f5d))

### Miscellaneous

- **grid:** bootstrap rc line ([2d9dab9](https://github.com/OysteinAmundsen/toolbox/commit/2d9dab902f77e041d21b1ffab58c375258e04a28))

## [3.0.0-beta.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.0-beta.3...grid-3.0.0-beta.4) (2026-07-13)

### Bug Fixes

- **grid/editing:** prevent cell-commit re-entrancy from duplicating history or bypassing preventDefault ([7bca625](https://github.com/OysteinAmundsen/toolbox/commit/7bca625d97edecb0ca29d193c970b3a641cf0631))
- **security:** remove DOM/XSS sinks in clipboard payload and llm-markdown regex (code-scanning [#37](https://github.com/OysteinAmundsen/toolbox/issues/37), [#35](https://github.com/OysteinAmundsen/toolbox/issues/35)) ([a393a29](https://github.com/OysteinAmundsen/toolbox/commit/a393a296bc7859c1a46ffa68eacf292bd5555904))

## [3.0.0-beta.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.0-beta.2...grid-3.0.0-beta.3) (2026-07-09)

### Features

- **grid:** carry structured clipboard payload in text/html for cross-window paste ([1b161a1](https://github.com/OysteinAmundsen/toolbox/commit/1b161a1eb09d17b2ea0964656f9c9fdba4a75972))

### Bug Fixes

- **grid:** resolve copy target from selection anchor + fix stale cell attribute ([61e1a91](https://github.com/OysteinAmundsen/toolbox/commit/61e1a911cfeef6f62850564e6e4aff896388c202))
- **grid:** strip copied header on cross-column paste ([5621121](https://github.com/OysteinAmundsen/toolbox/commit/56211210396abefc47f56da589f1a8ffb9892490))

## [3.0.0-beta.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.0-beta.1...grid-3.0.0-beta.2) (2026-07-09)

### Features

- **grid/clipboard:** add fillSelection to tile clipboard source across a larger selection ([#418](https://github.com/OysteinAmundsen/toolbox/issues/418)) ([22ea287](https://github.com/OysteinAmundsen/toolbox/commit/22ea287ae93300d826b6ef07bbd68986c7199824))
- **grid:** route updateRow/updateRows through data plugins via commitCellValue ([#420](https://github.com/OysteinAmundsen/toolbox/issues/420)) ([a3efd48](https://github.com/OysteinAmundsen/toolbox/commit/a3efd48824dea16d6e67551e4424aeef0f17634d))

## [3.0.0-beta.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-3.0.0-beta...grid-3.0.0-beta.1) (2026-07-08)

### Features

- **grid:** move column shorthand parser into core, wire into light-DOM config ([#276](https://github.com/OysteinAmundsen/toolbox/issues/276)) ([#414](https://github.com/OysteinAmundsen/toolbox/issues/414)) ([333233a](https://github.com/OysteinAmundsen/toolbox/commit/333233aa6839d95a4339fc8767099d91e9414bad))
- **grid:** support declarative tbw-grid-type light-dom typeDefaults ([#275](https://github.com/OysteinAmundsen/toolbox/issues/275)) ([a13d7cb](https://github.com/OysteinAmundsen/toolbox/commit/a13d7cb22fa9cdef94d6375b3431b39befbc3c10))

## [3.0.0-beta](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.17.4...grid-3.0.0-beta) (2026-07-06)

### ⚠ BREAKING CHANGES

- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400))

### Features

- **grid:** remove v2.x deprecations (events, reorder-rows, server-side cacheBlockSize, canMove, pinned-rows legacy API) ([#400](https://github.com/OysteinAmundsen/toolbox/issues/400)) ([c6fafe7](https://github.com/OysteinAmundsen/toolbox/commit/c6fafe73d4450c7aa57a58869da3b369e709bd43))

### Bug Fixes

- **grid:** honor column minWidth during drag resize and initial render ([#404](https://github.com/OysteinAmundsen/toolbox/issues/404)) ([fe6f104](https://github.com/OysteinAmundsen/toolbox/commit/fe6f104e92a880f401146914f27e90bf961edce2))

## [2.17.5](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.17.4...grid-2.17.5) (2026-07-03)

### Bug Fixes

- **grid:** honor column minWidth during drag resize and initial render ([#404](https://github.com/OysteinAmundsen/toolbox/issues/404)) ([27aa842](https://github.com/OysteinAmundsen/toolbox/commit/27aa8424bd2b0ae0ab7d1d3fc685211d5de0c5ce))

## [2.17.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.17.3...grid-2.17.4) (2026-06-19)

### Bug Fixes

- **context-menu:** preserve feature-path config across gridConfig re-resolution ([f15e744](https://github.com/OysteinAmundsen/toolbox/commit/f15e744085c5f72e1a2c069a48d3651546f5959b))

## [2.17.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.17.2...grid-2.17.3) (2026-06-15)

### Bug Fixes

- **grid:** reconcile displayed sticky-row clone on settle pass when set unchanged ([20f1d90](https://github.com/OysteinAmundsen/toolbox/commit/20f1d908a2d4cfd40e21813b6d3ea9af83a5a3a3))

## [2.17.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.17.1...grid-2.17.2) (2026-06-15)

### Bug Fixes

- **grid:** re-capture sticky-row clones after async framework cell content settles ([913ace6](https://github.com/OysteinAmundsen/toolbox/commit/913ace60b24e838cafb403dae4e3389096e3b7d1))

## [2.17.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.17.0...grid-2.17.1) (2026-06-10)

### Bug Fixes

- **selection:** don't auto-select first row/cell on initial load ([#392](https://github.com/OysteinAmundsen/toolbox/issues/392)) ([#393](https://github.com/OysteinAmundsen/toolbox/issues/393)) ([acec098](https://github.com/OysteinAmundsen/toolbox/commit/acec0981ca9cc838b48eb573045fb997a7564a60))

## [2.17.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.16.4...grid-2.17.0) (2026-06-09)

### Features

- **grid:** add columnInference 'merge' mode to overlay provided columns onto inferred set ([#388](https://github.com/OysteinAmundsen/toolbox/issues/388)) ([1fe2929](https://github.com/OysteinAmundsen/toolbox/commit/1fe292928ffad5c1372510ef1d63c17266e1b741))
- **grid:** declarative column order attribute for initial display ([#391](https://github.com/OysteinAmundsen/toolbox/issues/391)) ([3f47e90](https://github.com/OysteinAmundsen/toolbox/commit/3f47e904bf57ec28891e3611ad7d3e42ded052e9))

## [2.16.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.16.3...grid-2.16.4) (2026-06-08)

### Bug Fixes

- **grid:** inject **GRID_VERSION** into all build entries ([4afe1fb](https://github.com/OysteinAmundsen/toolbox/commit/4afe1fb72d3b58e2986235c193a1c578712964ef))

## [2.16.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.16.2...grid-2.16.3) (2026-06-07)

### Bug Fixes

- **grid/grid-angular:** honor activeTag in createGrid/queryGrid and Angular host/shell directives ([#382](https://github.com/OysteinAmundsen/toolbox/issues/382)) ([#383](https://github.com/OysteinAmundsen/toolbox/issues/383)) ([52fa3cf](https://github.com/OysteinAmundsen/toolbox/commit/52fa3cf3ca1783c4dfb04737f40d46dee11e4f50))

## [2.16.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.16.1...grid-2.16.2) (2026-06-04)

### Bug Fixes

- **grid:** re-render shell when only toolPanel.mode changes so data-mode updates ([330e34c](https://github.com/OysteinAmundsen/toolbox/commit/330e34c6cac2ba7808a20ba9099b8a2ee3b3d26f))

## [2.16.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.16.0...grid-2.16.1) (2026-06-04)

### Bug Fixes

- **shell:** re-anchor open dropdown tool panel after structural re-render ([#378](https://github.com/OysteinAmundsen/toolbox/issues/378)) ([#379](https://github.com/OysteinAmundsen/toolbox/issues/379)) ([b842521](https://github.com/OysteinAmundsen/toolbox/commit/b842521a5f5bf2948275d8e871a0a49ca8fb7177))

## [2.16.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.15.1...grid-2.16.0) (2026-06-03)

### Features

- **grid:** add 'dropdown' layout mode to shell tool panel ([#375](https://github.com/OysteinAmundsen/toolbox/issues/375)) ([#376](https://github.com/OysteinAmundsen/toolbox/issues/376)) ([f7d2654](https://github.com/OysteinAmundsen/toolbox/commit/f7d26547307738a8e858d0107cd71a7282a529c2))
- **grid:** add conditional (when) and severity to plugin dependencies ([#372](https://github.com/OysteinAmundsen/toolbox/issues/372)) ([#373](https://github.com/OysteinAmundsen/toolbox/issues/373)) ([311cee7](https://github.com/OysteinAmundsen/toolbox/commit/311cee7425cda17a7eab0c800eb0bf299394b0a6))
- **grid:** add shell.header.visible flag with Esc/click-outside/✕-button panel dismissal ([#371](https://github.com/OysteinAmundsen/toolbox/issues/371)) ([3eb390c](https://github.com/OysteinAmundsen/toolbox/commit/3eb390cf3f49565079c829ad7e3ae4c9923641b8))
- **grid:** expose col.\_\_element so plugins read their own light-DOM attributes ([#272](https://github.com/OysteinAmundsen/toolbox/issues/272)) ([#367](https://github.com/OysteinAmundsen/toolbox/issues/367)) ([fc22d3b](https://github.com/OysteinAmundsen/toolbox/commit/fc22d3b780b7aede7395035e857de1213d420080))
- **grid:** inline shell close button on single panel, omit it in dropdown mode ([f618df4](https://github.com/OysteinAmundsen/toolbox/commit/f618df4d69319dd4267deda6a470770195e423bb))
- **grid:** ServerSidePlugin reads data-src host attribute for zero-JS server fetch ([#369](https://github.com/OysteinAmundsen/toolbox/issues/369)) ([7b2a822](https://github.com/OysteinAmundsen/toolbox/commit/7b2a822cef577f85cb0de0d1bd908772b369a124))

### Bug Fixes

- **grid:** seed declarative editable/pinned once + clear on detach; drop dead renderer attr ([#272](https://github.com/OysteinAmundsen/toolbox/issues/272)) ([698d5af](https://github.com/OysteinAmundsen/toolbox/commit/698d5af36559ee75f730233555294fc7fe76099a))

## [2.15.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.15.0...grid-2.15.1) (2026-05-26)

### Bug Fixes

- **grid:** use median row-height sampling so an outlier row can't ratchet rowHeight ([aa78104](https://github.com/OysteinAmundsen/toolbox/commit/aa7810480a72a573fedcc227f5fff13e56280fea))

## [2.15.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.14.1...grid-2.15.0) (2026-05-24)

### Features

- **grid-vue:** add #header and #headerLabel slots to &lt;TbwGridColumn&gt; ([#350](https://github.com/OysteinAmundsen/toolbox/issues/350)) ([08ab19c](https://github.com/OysteinAmundsen/toolbox/commit/08ab19cc0d58832f3d2af1be3d06221293a4a01f))
- **grid:** add public 'render' event fired after every render-scheduler flush ([#345](https://github.com/OysteinAmundsen/toolbox/issues/345)) ([c7c8693](https://github.com/OysteinAmundsen/toolbox/commit/c7c8693112cb678c42b0c2e74d806458a5ad812c))

### Bug Fixes

- **editing:** keep native &lt;select&gt; popups intact during grid-mode keyboard interactions ([#347](https://github.com/OysteinAmundsen/toolbox/issues/347)) ([2d3379d](https://github.com/OysteinAmundsen/toolbox/commit/2d3379d9365366275f9936f8220dddee10989f0f))
- **grid/filtering:** use data-derived defaults for date and number filter panels ([42ec33d](https://github.com/OysteinAmundsen/toolbox/commit/42ec33d347320af4b972928f5acaf82d6fb1310b))

## [2.14.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.14.0...grid-2.14.1) (2026-05-21)

### Bug Fixes

- **grid:** scope global feature registry by grid version ([#343](https://github.com/OysteinAmundsen/toolbox/issues/343)) ([489f359](https://github.com/OysteinAmundsen/toolbox/commit/489f3596110aafe76ade666a650b9fac42eb1c6c))

## [2.14.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.13.1...grid-2.14.0) (2026-05-19)

### Features

- **grid:** auto-suffix tag for multi-version coexistence ([#339](https://github.com/OysteinAmundsen/toolbox/issues/339)) ([#342](https://github.com/OysteinAmundsen/toolbox/issues/342)) ([5585171](https://github.com/OysteinAmundsen/toolbox/commit/558517172444bb7eaaaeac3ca18b5519a4ad79dd))

### Bug Fixes

- **grid/responsive:** make hideHeader actually work and flip default to false ([47d0c94](https://github.com/OysteinAmundsen/toolbox/commit/47d0c9496e93923aa9707686bde095fdc4b6c120))

## [2.13.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.13.0...grid-2.13.1) (2026-05-15)

### Bug Fixes

- **grid-react:** batch portal teardown to silence flushSync warnings ([#330](https://github.com/OysteinAmundsen/toolbox/issues/330)) ([#333](https://github.com/OysteinAmundsen/toolbox/issues/333)) ([b6b586a](https://github.com/OysteinAmundsen/toolbox/commit/b6b586a227ba39f111edc2a930cda94233046c2a))
- **grid/tooltip:** clip tooltip arrow so its inner half no longer overlaps content ([#329](https://github.com/OysteinAmundsen/toolbox/issues/329)) ([e1a321a](https://github.com/OysteinAmundsen/toolbox/commit/e1a321a3bd7240a9086d52cd5378e81f4750eb22))
- **grid:** defer expandAll/collapseAll after setGroupOn so they target the new groups ([#335](https://github.com/OysteinAmundsen/toolbox/issues/335)) ([#336](https://github.com/OysteinAmundsen/toolbox/issues/336)) ([d00ee7f](https://github.com/OysteinAmundsen/toolbox/commit/d00ee7fe65f1a880f1a99a61cf7cd01384918f9c))

## [2.13.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.12.0...grid-2.13.0) (2026-05-14)

### Features

- **grid:** support datasets exceeding the browser's max element-height cap via fractional scroll mapping ([#326](https://github.com/OysteinAmundsen/toolbox/issues/326)) ([#327](https://github.com/OysteinAmundsen/toolbox/issues/327)) ([6711de1](https://github.com/OysteinAmundsen/toolbox/commit/6711de15b184151d18cce51336666f9122d01706))

### Bug Fixes

- **grid:** always-on focus trap that tracks last user focus ([#324](https://github.com/OysteinAmundsen/toolbox/issues/324)) ([e9558da](https://github.com/OysteinAmundsen/toolbox/commit/e9558daaa4925a8deb5811ee43c3a8f4fee87010))
- **grid:** break focus-trap restore loop that hangs vitest mid-suite ([788cf1f](https://github.com/OysteinAmundsen/toolbox/commit/788cf1fd81ec90927833da59adab7a1da85a0fed))
- **grid:** honor explicit numeric rowHeight; stabilize CSS-change detection ([9921f3c](https://github.com/OysteinAmundsen/toolbox/commit/9921f3c0679cd648da305a0ba5c75ab60ae89cfd))
- **grid:** refresh empty overlay when rows reference changes ([02112ea](https://github.com/OysteinAmundsen/toolbox/commit/02112ea618d89da239de754c51a43fa49a3b9652))
- **grid:** restore TRow/TValue names in module augmentations (TS2428) ([c894e52](https://github.com/OysteinAmundsen/toolbox/commit/c894e52e5d41ab11038661eab1947115991da782))
- **grid:** stabilize #measureRowHeight against content/CSS height drift ([ba89e2b](https://github.com/OysteinAmundsen/toolbox/commit/ba89e2b6098df987f5979943d63f04d5bc6ff2bf))

## [2.12.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.11.1...grid-2.12.0) (2026-05-13)

### Features

- **grid:** add emptyRenderer config for no-rows / error overlay ([#321](https://github.com/OysteinAmundsen/toolbox/issues/321)) ([#322](https://github.com/OysteinAmundsen/toolbox/issues/322)) ([63118e3](https://github.com/OysteinAmundsen/toolbox/commit/63118e308557bdbedb083b0c1bb20a279782217b))

## [2.11.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.11.0...grid-2.11.1) (2026-05-12)

### Bug Fixes

- **grid:** honor columnState on gridConfig re-assignment after init ([2370bdc](https://github.com/OysteinAmundsen/toolbox/commit/2370bdc5fdbd4b983018a14ef4064bda2a4615b6))

## [2.11.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.10.0...grid-2.11.0) (2026-05-12)

### Features

- **grid:** accept panelId in openToolPanel() for one-click panel routing ([#316](https://github.com/OysteinAmundsen/toolbox/issues/316)) ([#318](https://github.com/OysteinAmundsen/toolbox/issues/318)) ([ca58a1b](https://github.com/OysteinAmundsen/toolbox/commit/ca58a1b8f6ed4a512297313965483f3690ad079e))

### Bug Fixes

- **grid:** preserve adapter-rendered tool panels on idempotent re-parse ([#317](https://github.com/OysteinAmundsen/toolbox/issues/317)) ([33bdbc9](https://github.com/OysteinAmundsen/toolbox/commit/33bdbc9648927865481e5a3072a8bffdd4977775))

## [2.10.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.9.0...grid-2.10.0) (2026-05-11)

### Features

- **grid:** add toolPanel.initialState and toolPanel.locked; deprecate defaultOpen sidebar-open side effect ([138d865](https://github.com/OysteinAmundsen/toolbox/commit/138d86557d84fb6c4a9556cdb92812f9deb11fb5))

### Bug Fixes

- **grid:** include column groups in Excel and JSON exports ([#314](https://github.com/OysteinAmundsen/toolbox/issues/314)) ([#315](https://github.com/OysteinAmundsen/toolbox/issues/315)) ([8d5b12a](https://github.com/OysteinAmundsen/toolbox/commit/8d5b12a00b1493081a5150cb39089c7f9436732a))

## [2.9.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.8.1...grid-2.9.0) (2026-05-11)

### Features

- **grid:** add shell.header.toolPanelToggle opt-out for built-in toggle button ([fece3c7](https://github.com/OysteinAmundsen/toolbox/commit/fece3c753148f822bd62f63a6c9b525ab0866dbf))

## [2.8.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.8.0...grid-2.8.1) (2026-05-10)

### Bug Fixes

- **grid,grid-react,grid-angular:** honor gridConfig.features in dedup and template bridges ([45983a3](https://github.com/OysteinAmundsen/toolbox/commit/45983a3d0ca4957b7011a25c63bddadd001ed4fc))

## [2.8.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.7.3...grid-2.8.0) (2026-05-09)

### Features

- **grid/selection:** add column selection mode (closes [#269](https://github.com/OysteinAmundsen/toolbox/issues/269)) ([#308](https://github.com/OysteinAmundsen/toolbox/issues/308)) ([cffadcb](https://github.com/OysteinAmundsen/toolbox/commit/cffadcbf10cb185b46f4c33c9af6e92c225b0719))
- **grid:** add push mode for tool panel ([#295](https://github.com/OysteinAmundsen/toolbox/issues/295)) ([#299](https://github.com/OysteinAmundsen/toolbox/issues/299)) ([1907c7a](https://github.com/OysteinAmundsen/toolbox/commit/1907c7a77add24256d11e363acbadb3a9bc815cb))

### Bug Fixes

- **grid:** add type="button" to all internal buttons ([#296](https://github.com/OysteinAmundsen/toolbox/issues/296)) ([#297](https://github.com/OysteinAmundsen/toolbox/issues/297)) ([8fee9a3](https://github.com/OysteinAmundsen/toolbox/commit/8fee9a3df6a9765f70c6222b35bca409322b9a0e))

### Performance Improvements

- **grid:** defer rowIdMap rebuild from #rebuildRowModel to first read ([5b680d1](https://github.com/OysteinAmundsen/toolbox/commit/5b680d1f803ddf33249c40381a72a846717fb12c))

## [2.7.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.7.2...grid-2.7.3) (2026-05-07)

### Bug Fixes

- **grid:** defer undo/redo to browser native history when target is editable ([465acdc](https://github.com/OysteinAmundsen/toolbox/commit/465acdca1485c31a83d78203162a3a232c0f4b55))
- **grid:** let clipboard plugin skip paste events targeting editor inputs ([592889e](https://github.com/OysteinAmundsen/toolbox/commit/592889ee0825d474d310233854fe7187ff689cec))

### Performance Improvements

- **grid:** apply Schwartzian transform to multi-sort — cache keys once per row ([0cf2567](https://github.com/OysteinAmundsen/toolbox/commit/0cf25671c2c6857e6f015976d0e09355d3ce491b))
- **grid:** hoist pinPlaceholders check out of multi-sort comparator hot path ([ab3a437](https://github.com/OysteinAmundsen/toolbox/commit/ab3a437a8bd7ea80750eb102cfbe52fff46e1734))
- **grid:** pre-bind value getter per multi-sort chain link to remove valueAccessor branch from comparator hot path ([5ba2ed2](https://github.com/OysteinAmundsen/toolbox/commit/5ba2ed27e6aae06267589e052dc00382bf8d4ae8))
- **grid:** skip pin-loading checks when dataset has no placeholders, cache Intl.Collator for string sorts ([cdb8f7a](https://github.com/OysteinAmundsen/toolbox/commit/cdb8f7a0649a13076a567ff9385aa718b11d431e))

## [2.7.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.7.1...grid-2.7.2) (2026-05-06)

### Bug Fixes

- **selection,editing:** clear stale selection on rows replacement; auto-select edited row ([#284](https://github.com/OysteinAmundsen/toolbox/issues/284)) ([#285](https://github.com/OysteinAmundsen/toolbox/issues/285)) ([4c64ddd](https://github.com/OysteinAmundsen/toolbox/commit/4c64ddd4000d76db2b4d08632c6dc9487e7198f4))

## [2.7.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.7.0...grid-2.7.1) (2026-05-06)

### Bug Fixes

- **grid:** clear stale aria-expanded on recycled rows; add .tbw-row-expanded theming hook ([#282](https://github.com/OysteinAmundsen/toolbox/issues/282)) ([a3fb5b1](https://github.com/OysteinAmundsen/toolbox/commit/a3fb5b1ab873b785b283b06b8b918d7e7703ef4b))

## [2.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.6.0...grid-2.7.0) (2026-05-04)

### Features

- **context-menu:** aria-haspopup/aria-expanded on ContextMenu trigger ([#265](https://github.com/OysteinAmundsen/toolbox/issues/265)) ([64132cb](https://github.com/OysteinAmundsen/toolbox/commit/64132cb0a60854828343b1aab93d7f7bc886e1f0))
- **grid:** add gridAriaLabelledBy config ([#266](https://github.com/OysteinAmundsen/toolbox/issues/266)) ([12421d5](https://github.com/OysteinAmundsen/toolbox/commit/12421d5d06e999ef2131d82de94e4ec8768bddb3))
- **grid:** add gridAriaRoleDescription config ([#268](https://github.com/OysteinAmundsen/toolbox/issues/268)) ([448a6e1](https://github.com/OysteinAmundsen/toolbox/commit/448a6e11f3cd1228ef10d1447203e0da86c323fe))
- **grid:** sticky-rows plugin ([#279](https://github.com/OysteinAmundsen/toolbox/issues/279)) ([fb00a1e](https://github.com/OysteinAmundsen/toolbox/commit/fb00a1e40fd8dbb26f8ca6b5f6aec55c06ca5977))
- **grouping-rows/tree:** add gridAriaRoleDescription config ([#268](https://github.com/OysteinAmundsen/toolbox/issues/268)) ([4da8afb](https://github.com/OysteinAmundsen/toolbox/commit/4da8afb9efeab3637a949a848ae214e3f15fcbea))

## [2.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.5.0...grid-2.6.0) (2026-05-02)

### Features

- **adapters:** add 10 missing grid events to vue & angular + drift guard ([c524fbf](https://github.com/OysteinAmundsen/toolbox/commit/c524fbf809bbdd1450e38bd165ff40eb30a643de))
- **grid/pinned-rows:** unified slots[] API (issue [#255](https://github.com/OysteinAmundsen/toolbox/issues/255)) ([#257](https://github.com/OysteinAmundsen/toolbox/issues/257)) ([8a84f0d](https://github.com/OysteinAmundsen/toolbox/commit/8a84f0dc27c64a68645a72ee6c1cda8ce59a6929))

### Bug Fixes

- **grid/pinned-rows:** render top slot wrappers when .header is nested in .rows-body ([d781366](https://github.com/OysteinAmundsen/toolbox/commit/d781366bf72bd52dc35dec74bacf56ac2692c9f8))
- **grid:** allow features.editing=false to suppress missing-plugin validation ([1025e66](https://github.com/OysteinAmundsen/toolbox/commit/1025e666974f179fadd0ca975b314704ea204107))
- **grid:** preserve runtime column state when same gridConfig reference is re-assigned ([9652cd5](https://github.com/OysteinAmundsen/toolbox/commit/9652cd5b0828d0092d9a0a16296eca1bf3d571de))
- **grid:** register column-visibility event; restore adapter props ([30dd280](https://github.com/OysteinAmundsen/toolbox/commit/30dd280ed8a0153eab030969d9a57ca6b681ccd5))

## [2.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.4.1...grid-2.5.0) (2026-04-29)

### Features

- **grid-vue:** overlay editor ([#253](https://github.com/OysteinAmundsen/toolbox/issues/253)) ([ca478ff](https://github.com/OysteinAmundsen/toolbox/commit/ca478ff162b8dd83b247ec28e8eaabeac7096127))

### Bug Fixes

- **grid-react,grid/editing:** scope releaseCell cleanup by DOM and dedupe knowledge entry (PR [#249](https://github.com/OysteinAmundsen/toolbox/issues/249) review) ([f3f784a](https://github.com/OysteinAmundsen/toolbox/commit/f3f784a031dbfd38c9b6afaf3dc675aa020bd892))
- **grid,grid-react,grid-vue,grid-angular:** release renderers and flush editors on cell teardown ([#250](https://github.com/OysteinAmundsen/toolbox/issues/250)) ([3121b5f](https://github.com/OysteinAmundsen/toolbox/commit/3121b5f091663514692b53bc59863836637915bb))
- **grid,grid-react:** release cells on pool shrink + clear, harden portal prune ([#250](https://github.com/OysteinAmundsen/toolbox/issues/250)) ([5c22293](https://github.com/OysteinAmundsen/toolbox/commit/5c22293d65fe39d79f50faa91c13f9b8a9bb3374))
- **grid/editing:** keep arrow keys in editor while row is in edit mode ([fd0a9eb](https://github.com/OysteinAmundsen/toolbox/commit/fd0a9eb563e763a5948684f8bc4a4a13cc755091))

## [2.4.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.4.0...grid-2.4.1) (2026-04-26)

### Bug Fixes

- **grid:** address PR [#248](https://github.com/OysteinAmundsen/toolbox/issues/248) second QA round ([2cade7c](https://github.com/OysteinAmundsen/toolbox/commit/2cade7c1a7d075df4289420024b93830df03deaa))
- **grid:** address PR review on aria + e2e (PR [#248](https://github.com/OysteinAmundsen/toolbox/issues/248)) ([e268521](https://github.com/OysteinAmundsen/toolbox/commit/e2685212017d2057e6c8f94c5e2f59366819a2e9))
- **grid:** close a11y docs/code drift ([7de5b0b](https://github.com/OysteinAmundsen/toolbox/commit/7de5b0b2f85436e46d7a7c9cec3f7ec7fdf9985f))
- **grid:** cross-window move coordination for row-drag-drop via BroadcastChannel ([927a4b6](https://github.com/OysteinAmundsen/toolbox/commit/927a4b6edbe9a671f7bd496625f0399f0da73bbe))

### Enhancements

- **grid:** add missing dragFrom config, row-clone drag image, and cross-window BroadcastChannel coordination ([2879631](https://github.com/OysteinAmundsen/toolbox/commit/2879631519491bbf69500201ee763902d1f01977))

### Performance Improvements

- **filtering:** cache column-by-field lookup map ([ee52f1a](https://github.com/OysteinAmundsen/toolbox/commit/ee52f1a83eb5f1afb6e344c441f059221040a35b))

## [2.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.3.0...grid-2.4.0) (2026-04-25)

### Features

- **grid:** AbortSignal cancellation for ServerSide getRows + Angular fromObservable bridge ([#244](https://github.com/OysteinAmundsen/toolbox/issues/244)) ([d3a861a](https://github.com/OysteinAmundsen/toolbox/commit/d3a861a46cb81e65d1d311850cdd63f6b6d91512))
- **grid:** add export plugin data accessors and ExportMode parameter ([#245](https://github.com/OysteinAmundsen/toolbox/issues/245)) ([dae9d76](https://github.com/OysteinAmundsen/toolbox/commit/dae9d76e2af780ade780cfac6c81d12ce1920856))
- **grid:** RowDragDropPlugin — drag rows within and across grids ([#225](https://github.com/OysteinAmundsen/toolbox/issues/225)) ([#246](https://github.com/OysteinAmundsen/toolbox/issues/246)) ([4a22beb](https://github.com/OysteinAmundsen/toolbox/commit/4a22bebfcad0d26df2302290b73761b090f429d7))

### Bug Fixes

- **grid:** apply column state immediately when initialized to avoid silent re-apply on next reset ([8f9904a](https://github.com/OysteinAmundsen/toolbox/commit/8f9904ac08f4f36f5d1a6aa72edb5b0ff522811b))
- **grid:** honor gridConfig.sortHandler in TreePlugin and ServerSidePlugin local sort ([73282b7](https://github.com/OysteinAmundsen/toolbox/commit/73282b700af16c54b36a3def28965b1717764820))
- **grid:** paint row-selection border above pinned (sticky) cells via z-index ([5ac5dc8](https://github.com/OysteinAmundsen/toolbox/commit/5ac5dc883fbdaf9de105106e25a646245cee81ce))
- **grid:** preserve source row identity in TreePlugin.processRows ([#241](https://github.com/OysteinAmundsen/toolbox/issues/241)) ([8f165bd](https://github.com/OysteinAmundsen/toolbox/commit/8f165bd2c34d7e1b80b86ea14b63973bef099fb1))

## [2.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.2.0...grid-2.3.0) (2026-04-22)

### Features

- **grid-vue:** column shorthand + columnDefaults + plugin dep validation; add adapter-conformance ([#237](https://github.com/OysteinAmundsen/toolbox/issues/237)) ([1f84ecc](https://github.com/OysteinAmundsen/toolbox/commit/1f84ecc5240f3d33cf78c70600d3cc465fcf9bf4))
- **grid:** add ColumnConfig.lockPosition to lock per-column reordering ([b5bfe77](https://github.com/OysteinAmundsen/toolbox/commit/b5bfe779a6bb76125ad5ead7c9ffcd8b06242574))
- **grid:** promote meta.\* column flags to first-class ColumnConfig properties ([5f6fb95](https://github.com/OysteinAmundsen/toolbox/commit/5f6fb955a2c03854109a0284d9a091722c763ee8))
- **grid:** promote utility column flag to public API, hide utility columns from print and reorder ([1b06458](https://github.com/OysteinAmundsen/toolbox/commit/1b0645803e12dc7453e9be8ef3acf4ebf9145945))

### Bug Fixes

- **grid:** expose applyColumnState() as public method ([133a8be](https://github.com/OysteinAmundsen/toolbox/commit/133a8be31dce835f897ea2def8b558e977dad69c)), closes [#237](https://github.com/OysteinAmundsen/toolbox/issues/237)
- **grid:** trigger row re-render from MultiSortPlugin on sort-clear via applyColumnState ([4181fb7](https://github.com/OysteinAmundsen/toolbox/commit/4181fb782a1d25bf72c72a3003b3ab509c7e400c))

## [2.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.1.1...grid-2.2.0) (2026-04-20)

### Features

- **grid:** add column.valueAccessor as single source of truth for cell value resolution ([#230](https://github.com/OysteinAmundsen/toolbox/issues/230)) ([33c10e7](https://github.com/OysteinAmundsen/toolbox/commit/33c10e723fb8aefc01726a174953d8f2aaf5fc92))
- **grid:** add loadThreshold for ServerSidePlugin prefetch ([d0f9135](https://github.com/OysteinAmundsen/toolbox/commit/d0f91355608ff18474c6eef624002e03c881ec70))
- **grid:** add sortMode and filterMode for local sort/filter ([#231](https://github.com/OysteinAmundsen/toolbox/issues/231)) ([17af7b7](https://github.com/OysteinAmundsen/toolbox/commit/17af7b75ebe7a529569c27d5547352f69a74d362))
- **grid:** expose tbw-scroll CustomEvent for scroll-driven consumer use cases ([#234](https://github.com/OysteinAmundsen/toolbox/issues/234)) ([259171e](https://github.com/OysteinAmundsen/toolbox/commit/259171ed2e0f1735f4d277f6ad223987ee616390))

### Bug Fixes

- **grid:** correct row count display for server-side data in pinned-rows ([afda185](https://github.com/OysteinAmundsen/toolbox/commit/afda1851c36ae9b8d89951f3e2aa9b1be7408f87))
- **grid:** server-side sort/filter blanking + filter unique-value fallback ([8509857](https://github.com/OysteinAmundsen/toolbox/commit/85098577957e735000de192806a2d1f32a1a736d))
- when sourceRows is empty, treat processed count as the total. Treat processed &lt; source as a custom-pipeline filter signal; otherwise default filteredRows to totalRows so the panel correctly hides when no filter is applied. ([afda185](https://github.com/OysteinAmundsen/toolbox/commit/afda1851c36ae9b8d89951f3e2aa9b1be7408f87))

## [2.1.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.1.0...grid-2.1.1) (2026-04-17)

### Bug Fixes

- **grid:** pinned-rows filteredRows now reflects externally filtered data ([d9e6e04](https://github.com/OysteinAmundsen/toolbox/commit/d9e6e04f0c0c14962f8123c060295f98860645ad))
- **grid:** sanitize renderer & light-DOM HTML to prevent XSS ([36e396f](https://github.com/OysteinAmundsen/toolbox/commit/36e396fc5ed9d99b2025720c1c3cf00a95245ca8))
- **grid:** skip blank cells in numeric aggregators and number filter inputs ([abfe4bf](https://github.com/OysteinAmundsen/toolbox/commit/abfe4bfbdff883a03574402743d4602e0ace746d))

## [2.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-2.0.0...grid-2.1.0) (2026-04-16)

### Features

- **grid:** add config-driven dataSource to ServerSideConfig ([6fccbd2](https://github.com/OysteinAmundsen/toolbox/commit/6fccbd27e6bacb9bf03ae88bf5616519e359a8f3))

## [2.0.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.31.3...grid-2.0.0) (2026-04-16)

### ⚠ BREAKING CHANGES

- **grid:** Remove async `groups()` callback and `rows()` callback from GroupingRowsConfig. GroupingRows now uses ServerSidePlugin for server-side data via the datasource event bus.
- **grid:** Remove standalone TreeDataSource, TreeGetRowsParams, TreeGetRowsResult types and dataSource/pageSize config options. Tree now uses ServerSidePlugin for server-side data via the datasource event bus (datasource:data, datasource:children, datasource:viewport-mapping).
- **grid:** ServerSideDataSource params renamed: startRow→startNode, endRow→endNode, totalRowCount→totalNodeCount, lastRow→lastNode. getTotalRowCount()/isRowLoaded() deprecated in favor of getTotalNodeCount()/isNodeLoaded().
- Remove ~106 deprecated APIs across grid core and all framework adapters.

### Features

- **grid:** accessibility hardening — axe-core, live announcements, A11yConfig ([#189](https://github.com/OysteinAmundsen/toolbox/issues/189)) ([d722e77](https://github.com/OysteinAmundsen/toolbox/commit/d722e77e2384f88a49c58ef21b3cc14c00187fd3))
- **grid:** add datasource integration to MasterDetail plugin ([a3ad4f8](https://github.com/OysteinAmundsen/toolbox/commit/a3ad4f8c8b77e8474ec08328e9d1f4981770219d))
- **grid:** add pre-defined group mode for server-side row grouping ([#187](https://github.com/OysteinAmundsen/toolbox/issues/187)) ([8ffe759](https://github.com/OysteinAmundsen/toolbox/commit/8ffe7596645833a4d24d0c965513a78dd2ced75c))
- **grid:** integrate GroupingRows plugin with unified DataSource architecture ([7cebae0](https://github.com/OysteinAmundsen/toolbox/commit/7cebae0ef089717f7cb1b9462eae9dab8e0f6f36))
- **grid:** integrate Tree plugin with unified DataSource architecture ([48c811a](https://github.com/OysteinAmundsen/toolbox/commit/48c811a0c34e9331a1fc03e74d9381afed68185c))
- **grid:** styled Excel export with cell formatting ([#188](https://github.com/OysteinAmundsen/toolbox/issues/188)) ([e7b78db](https://github.com/OysteinAmundsen/toolbox/commit/e7b78dbd63b1917cd3546d8c84728a03ff158c72))
- **grid:** support lazy-loading tree data via TreeDataSource ([#216](https://github.com/OysteinAmundsen/toolbox/issues/216)) ([61c46e5](https://github.com/OysteinAmundsen/toolbox/commit/61c46e54230f2a39e510b6f6c01887e830eb6ca4))
- **grid:** tree lazy child loading + serverside infinite scroll (lastNode) ([78f4be3](https://github.com/OysteinAmundsen/toolbox/commit/78f4be306f35505f97fe4389bed7ee7f648fc031))
- remove deprecated APIs for v2 ([#186](https://github.com/OysteinAmundsen/toolbox/issues/186)) ([c1b4a95](https://github.com/OysteinAmundsen/toolbox/commit/c1b4a95fbf74950d168ea0df706d31d0d813c930))

### Bug Fixes

- **grid:** pass grid reference in CellRenderContext for all render paths ([f8ec228](https://github.com/OysteinAmundsen/toolbox/commit/f8ec228fa57af12db1151b35d28c43243ac73acb))
- **grid:** prevent event emission when DataGridElement is not connected ([88648b3](https://github.com/OysteinAmundsen/toolbox/commit/88648b30e2636c8ba1cdde889a92258c093eaec4))
- **grid:** re-render tool panel content after plugin re-initialization ([3552c94](https://github.com/OysteinAmundsen/toolbox/commit/3552c943b53ce6c8e24e4efe070220bfb4debef2))
- **grid:** sort group headers alphabetically instead of by data row encounter order ([4481072](https://github.com/OysteinAmundsen/toolbox/commit/44810720339a53e7d6672245e1511eb7cb644bfe))
- **grid:** use filterValue extractor for all filter operators ([5e1ef3c](https://github.com/OysteinAmundsen/toolbox/commit/5e1ef3cc08153baa7e3928dd6f0eff76bc6f5ce0))

### Performance Improvements

- **grid:** add comprehensive benchmarks for plugins, pipelines, and E2E regression ([0850cd8](https://github.com/OysteinAmundsen/toolbox/commit/0850cd85614ca1ff1afd84044796e747aafd6d0f))
- **grid:** compact internal constants and deduplicate keyboard helpers ([d236f94](https://github.com/OysteinAmundsen/toolbox/commit/d236f947a913a2f8cb12736f48ca81adafd789f6))
- **grid:** eliminate redundant O(n) work in row update and sort hot paths ([4ccf6cb](https://github.com/OysteinAmundsen/toolbox/commit/4ccf6cb26ffe1db37cb21dfdcfb2b592ff21c813))
- **grid:** optimize for better performance ([de3cb0e](https://github.com/OysteinAmundsen/toolbox/commit/de3cb0e6d46302e3602a9980468f2da32eaf53ad))
- **grid:** optimize hot paths in master-detail, pivot, pinned-columns, and aggregators ([96cc014](https://github.com/OysteinAmundsen/toolbox/commit/96cc014c452c379e6e3616a3e20618f5f6e24fd7))

### Code Refactoring

- **grid:** unified datasource architecture for ServerSidePlugin (Phase 1) ([c49e492](https://github.com/OysteinAmundsen/toolbox/commit/c49e492b0fc058049fa36a965d1007643c691c8d))

## [1.31.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.31.2...grid-1.31.3) (2026-04-15)

### Bug Fixes

- **grid,grid-angular:** tooltip anchor guard and overlay editor init ([4c71a0a](https://github.com/OysteinAmundsen/toolbox/commit/4c71a0ae7d62923b26ad2394ee829acaf2600c88))
- **grid,grid-react:** thread gridEl for multi-grid portal resolution ([f18e397](https://github.com/OysteinAmundsen/toolbox/commit/f18e3975ccd22336bf65cbb44710dabe8781fe53))
- **grid:** delegate sorting to render scheduler when processRows plugins are active ([#212](https://github.com/OysteinAmundsen/toolbox/issues/212)) ([03af9c4](https://github.com/OysteinAmundsen/toolbox/commit/03af9c4382d52b7900a42781f913e8e3e2c52bf4))
- **grid:** fix tree plugin with pinned columns ([#214](https://github.com/OysteinAmundsen/toolbox/issues/214)) ([a38c893](https://github.com/OysteinAmundsen/toolbox/commit/a38c893cc141eb217c85a3ec96a300c903ed584a))

## [1.31.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.31.1...grid-1.31.2) (2026-04-13)

### Bug Fixes

- **grid:** preserve grid DOM during shell refresh to retain event listeners ([c53a12e](https://github.com/OysteinAmundsen/toolbox/commit/c53a12e14299b7634c46361e663bffa417f2fa04))

## [1.31.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.31.0...grid-1.31.1) (2026-04-13)

### Bug Fixes

- **grid:** anchor filter panel to filter button instead of header cell ([c87b73b](https://github.com/OysteinAmundsen/toolbox/commit/c87b73b1ce3732c583bee4dc8ee283cab11c326c))
- **grid:** sort set filter values numerically for number columns ([#205](https://github.com/OysteinAmundsen/toolbox/issues/205)) ([0f616a5](https://github.com/OysteinAmundsen/toolbox/commit/0f616a5cf2b6c6b8ffb790afcd5c631c5581b498))

## [1.31.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.30.3...grid-1.31.0) (2026-04-11)

### Features

- **grid:** add CSS-first icon system with hybrid JS override ([#185](https://github.com/OysteinAmundsen/toolbox/issues/185)) ([3f63636](https://github.com/OysteinAmundsen/toolbox/commit/3f636365b6bc99c921b6e8ff2105842aed4cbffe))

### Bug Fixes

- **grid:** added missing pivot column sorting via header click ([#183](https://github.com/OysteinAmundsen/toolbox/issues/183)) ([#184](https://github.com/OysteinAmundsen/toolbox/issues/184)) ([7ec66c0](https://github.com/OysteinAmundsen/toolbox/commit/7ec66c072d10d7fefae6394b43a2fb11161dc1b8))
- **grid:** apply value formatting in pivot rendering, fix grand total in row model ([de0eb2e](https://github.com/OysteinAmundsen/toolbox/commit/de0eb2e001e2e3db02f7963c4f0b420fdc8fa3be))
- **grid:** stabilize row height when entering edit mode ([ccf2a5e](https://github.com/OysteinAmundsen/toolbox/commit/ccf2a5eac88e57a1f0313527e6b18441c4f02d1a))

### Enhancements

- **grid:** enhance pivot plugin with events, custom aggregators, sorting, and formatting ([a70304b](https://github.com/OysteinAmundsen/toolbox/commit/a70304b4ecda0effcdb5e30c03cf5b00d4729489))

### Performance Improvements

- **grid:** eliminate collectRows post-pass in grouping-rows tree build ([e215913](https://github.com/OysteinAmundsen/toolbox/commit/e215913337dcd9ae7e4fa0d25292a4633908d488))

## [1.30.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.30.2...grid-1.30.3) (2026-04-11)

### Bug Fixes

- **grid:** correct row count for multi-level group headers ([#179](https://github.com/OysteinAmundsen/toolbox/issues/179)) ([#181](https://github.com/OysteinAmundsen/toolbox/issues/181)) ([0af8672](https://github.com/OysteinAmundsen/toolbox/commit/0af8672abf9981900ff2885218c499a5ae9e7ad9))
- **grid:** eliminate socket.dev security warnings from published bundle ([022b052](https://github.com/OysteinAmundsen/toolbox/commit/022b052d9bef4046a8faa7286d2e3ab25de56ac4))

## [1.30.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.30.1...grid-1.30.2) (2026-04-09)

### Bug Fixes

- **grid:** add missing filterType augmented column option ([907ff39](https://github.com/OysteinAmundsen/toolbox/commit/907ff3962f7ed70ef3e3c27e11f4304cac67397e))

## [1.30.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.30.0...grid-1.30.1) (2026-04-08)

### Bug Fixes

- **grid:** capture abort signal eagerly to prevent listener leak in filter panel ([e7d23a6](https://github.com/OysteinAmundsen/toolbox/commit/e7d23a68ebd7372217849eb216abf224bcf1cff4))

## [1.30.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.29.0...grid-1.30.0) (2026-04-08)

### Features

- **grid:** split explicit column group headers at pin boundaries ([252083f](https://github.com/OysteinAmundsen/toolbox/commit/252083fc5764502b7257646a165bb5efa8265e63))

### Bug Fixes

- **grid:** column reorder visual update and FLIP animation direction ([c2e73e4](https://github.com/OysteinAmundsen/toolbox/commit/c2e73e4ed940eab69e89d3100b8233f694787ae6))
- **grid:** sticky positioning and group-end adjustments for better cell rendering during scroll ([d4f884b](https://github.com/OysteinAmundsen/toolbox/commit/d4f884bf63d9f4a3122d8336fa34d2d3da26e8f0))

### Performance Improvements

- **grid:** replace ES6+ loop patterns with indexed for loops in hot paths ([7806c58](https://github.com/OysteinAmundsen/toolbox/commit/7806c58ada7a75fd1cdd7cfc3514a57aabf1d455))
- **grid:** revert NodeList/native C++ optimizations that hurt speed ([e9cfe31](https://github.com/OysteinAmundsen/toolbox/commit/e9cfe3199903a57fa0c2cef74d813bdcfeeca8f7))

## [1.29.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.28.2...grid-1.29.0) (2026-04-05)

### Features

- **grid:** add public sort() API for programmatic single-column sorting ([a5a475c](https://github.com/OysteinAmundsen/toolbox/commit/a5a475cf2e290d3a72451842bf7f3e7eb59ecd7b))

### Bug Fixes

- **grid-vue,grid-react:** close adapter API parity gaps ([3ff3e9a](https://github.com/OysteinAmundsen/toolbox/commit/3ff3e9a8ae0d9e03bfa4ef73f6637a344f4c7a02))
- **grid:** prevent stale velocity from causing scroll after touch hold ([92dca5f](https://github.com/OysteinAmundsen/toolbox/commit/92dca5f292ed06db656fe5ffa886c2b3ad7d3aeb))
- **grid:** prevent sticky hover highlight on touch devices during scroll ([82256fe](https://github.com/OysteinAmundsen/toolbox/commit/82256fe005830599f214bc25e377c96251226a6e))

### Performance Improvements

- **grid, docs:** fair benchmark methodology and forceLayout optimization ([81ccda3](https://github.com/OysteinAmundsen/toolbox/commit/81ccda36ae878fc3d1f4eaa13650886765421604))
- **grid, docs:** optimize filter/sort pipeline and improve benchmark methodology ([6f6f574](https://github.com/OysteinAmundsen/toolbox/commit/6f6f574b16488a45c335c4559e8df5cfae20837d))
- **grid:** column resize O(1) fast path + multiSort in-place sort ([7aeb192](https://github.com/OysteinAmundsen/toolbox/commit/7aeb192a4f710a525a81a8f185e2ece853ce7726))
- **grid:** in-place sort for internal paths, eliminating O(n) array copy ([8b87261](https://github.com/OysteinAmundsen/toolbox/commit/8b872610a986fffe25b4ac6122c2cf6a66dbf0df))
- **grid:** optimize filtering hot path with compiled predicates ([6b5287a](https://github.com/OysteinAmundsen/toolbox/commit/6b5287a0516ae76e19f40535d5b5b16530308de7))

## [1.28.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.28.1...grid-1.28.2) (2026-03-29)

### Bug Fixes

- **grid:** add type anchors to feature modules for bundler compatibility ([721e610](https://github.com/OysteinAmundsen/toolbox/commit/721e610482fd4575eab6d37260e1606f1fa76a58))
- **grid:** make FeatureConfig reject unknown feature keys via sentinel type ([19e4428](https://github.com/OysteinAmundsen/toolbox/commit/19e4428917418c140e61a08c27e5f9181ebd042f))

## [1.28.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.28.0...grid-1.28.1) (2026-03-26)

### Bug Fixes

- **grid,grid-angular:** release editor components before re-render to prevent overlay leaks ([a7b1315](https://github.com/OysteinAmundsen/toolbox/commit/a7b1315d4342d573c158eb2e97b63c89a3e22b8f))
- **grid:** release editor DOM in fastPatchRow standard path before overwriting cell content ([a91dc30](https://github.com/OysteinAmundsen/toolbox/commit/a91dc30bd6da0959d4b20b0fc4eeb4eb0fb25e7a))

### Enhancements

- **grid:** clipboard copy-what-you-see using column format and DOM text ([4798cab](https://github.com/OysteinAmundsen/toolbox/commit/4798caba5c0d4b1209b9bf86f6416fa0b0703af8))

## [1.28.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.27.2...grid-1.28.0) (2026-03-26)

### Features

- **grid:** add TooltipPlugin with popover-based overflow tooltips ([61fc11c](https://github.com/OysteinAmundsen/toolbox/commit/61fc11c1b755b8eabbd019e37901e2a84ee8bf8a))

### Bug Fixes

- **grid:** sanitize icon HTML to prevent XSS via innerHTML ([7c5a8e8](https://github.com/OysteinAmundsen/toolbox/commit/7c5a8e8799f2b71f57865e22c9888ff28fcc5715))

## [1.27.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.27.1...grid-1.27.2) (2026-03-25)

### Bug Fixes

- **grid:** recompute excludedValues for `in` filters when source data changes ([edf50e9](https://github.com/OysteinAmundsen/toolbox/commit/edf50e93be9a5e135983a9fbae5af613dcfb88af))

### Enhancements

- **grid:** add filtering UX helpers — stale detection, set helpers, data ranges, blank toggle ([#166](https://github.com/OysteinAmundsen/toolbox/issues/166), [#167](https://github.com/OysteinAmundsen/toolbox/issues/167), [#168](https://github.com/OysteinAmundsen/toolbox/issues/168), [#169](https://github.com/OysteinAmundsen/toolbox/issues/169)) ([b5452a8](https://github.com/OysteinAmundsen/toolbox/commit/b5452a8d04eb73caa96216004c1e50ae7c155309))

## [1.27.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.27.0...grid-1.27.1) (2026-03-23)

### Bug Fixes

- **grid:** fix custom elements manifest for webcomponents.org compatibility ([194ed8f](https://github.com/OysteinAmundsen/toolbox/commit/194ed8f7dc1a3e95c93e65b79ca0dbfdf7759005))

## [1.27.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.26.2...grid-1.27.0) (2026-03-22)

### Features

- **grid:** enable master-detail and row-grouping plugins to work together ([ea5461d](https://github.com/OysteinAmundsen/toolbox/commit/ea5461d97e1e4af8e90daa0f05eed6d3279ae710))
- **grid:** fragment column groups when columns are reordered across boundaries ([4b91a77](https://github.com/OysteinAmundsen/toolbox/commit/4b91a770e487176a15b4101546e2f04ede73e37e))
- **grid:** make PinnedColumnsPlugin and GroupingColumnsPlugin compatible ([d6a30e4](https://github.com/OysteinAmundsen/toolbox/commit/d6a30e4f66a37268888d7e60e091296d01f85c68))
- **grid:** support overlay label in per-column aggregation rows ([ea5e3b3](https://github.com/OysteinAmundsen/toolbox/commit/ea5e3b3e6631e50058bde54a15186a18c758a614))

### Bug Fixes

- **grid:** declare incompatible plugin combinations for row-model and server-side plugins ([c46bc30](https://github.com/OysteinAmundsen/toolbox/commit/c46bc30ea1ff00737fc524cf39a871cfafbb3af3))
- **grid:** downgrade TBW021 optional dependency diagnostic to console.debug ([ecef0cd](https://github.com/OysteinAmundsen/toolbox/commit/ecef0cd392d7ca7a058ecb5fdf66ec010a363eb9))
- **grid:** fix aggregation cell alignment shift from sticky label grid placement ([360a853](https://github.com/OysteinAmundsen/toolbox/commit/360a853893c92cebfd1221ba0854598a491b6a26))
- **grid:** pin column group headers and fix group-end borders at pin boundaries ([437eb54](https://github.com/OysteinAmundsen/toolbox/commit/437eb54587688ef7195c2e9b8e62a9a336f053b4))
- **grid:** pin column group headers with their pinned columns ([4e3e7b1](https://github.com/OysteinAmundsen/toolbox/commit/4e3e7b1f54dae8876c6e4096637fb9bc8c466571))
- **grid:** prevent data columns from being absorbed into adjacent group headers ([dadbf56](https://github.com/OysteinAmundsen/toolbox/commit/dadbf56287ef1ac95ba6c6faf3c79fe26ee763fd))
- **grid:** recalculate virtual scroll height when theme changes row height ([e833ac4](https://github.com/OysteinAmundsen/toolbox/commit/e833ac432baf14e4aa37688a761b79d26946e95b))
- **grid:** remove stale responsive/groupingRows incompatibility — variable row heights now supported ([7e1c13f](https://github.com/OysteinAmundsen/toolbox/commit/7e1c13fa880bde390bdad315d2aa95906f8ceb4b))
- **grid:** replace unreliable children[0] with querySelector in plugins ([a4b6fff](https://github.com/OysteinAmundsen/toolbox/commit/a4b6fff7d24902f8f56ea5df11f16c8214806ab8))
- **grid:** separate resize handle hit area from visual width and freeze columns during resize ([a80088e](https://github.com/OysteinAmundsen/toolbox/commit/a80088e704b21050e112c83366181ddd1162ad3d))
- **grid:** support group header drag in grid and fragment-aware visibility panel ([f1d2d1c](https://github.com/OysteinAmundsen/toolbox/commit/f1d2d1c344a1e6ab45e58aa7e1ba45740870a2d8))

## [1.26.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.26.1...grid-1.26.2) (2026-03-20)

### Bug Fixes

- **grid:** recalculate scroll height when entering CSS-only responsive card mode ([8d9f9b2](https://github.com/OysteinAmundsen/toolbox/commit/8d9f9b2161b51313228fdb4b97bcffb0cc5109e5))

## [1.26.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.26.0...grid-1.26.1) (2026-03-19)

### Bug Fixes

- **grid:** apply per-row --tbw-row-height override for variable-height mode ([4e595da](https://github.com/OysteinAmundsen/toolbox/commit/4e595da1176dc87846d2120fe0f73e109ac7aae0))
- **grid:** clean up changedRowIds on revert when dirtyTracking is disabled ([2ff51b3](https://github.com/OysteinAmundsen/toolbox/commit/2ff51b30e56f4e1884df2c702d84cfda88162943))
- **grid:** prefer click target when focusing in editor ([3c956a0](https://github.com/OysteinAmundsen/toolbox/commit/3c956a06cec8861c95915092068ca6e2a5bd932a))
- **grid:** re-evaluate per-cell editability on row recycle in grid edit mode ([5c55ddd](https://github.com/OysteinAmundsen/toolbox/commit/5c55dddaddb9b3e75408b2c662f9d1ffc4669526))
- **grid:** rectify variable row height and editor non-primitive handling ([66b780d](https://github.com/OysteinAmundsen/toolbox/commit/66b780d4c48e041f389d5171c7ba840ebfeccf2c))
- **grid:** skip non-primitive values in template editor auto-update ([f8d6d5d](https://github.com/OysteinAmundsen/toolbox/commit/f8d6d5df1ca62fda68792ac3a24ba3caabbe4511))
- **grid:** skip wheel intercept when native select picker is open ([1d35f3a](https://github.com/OysteinAmundsen/toolbox/commit/1d35f3ab419a9a03524f812bedded1c8cb10dd86))

### Enhancements

- **grid:** sort filter panel items with selected first ([933c746](https://github.com/OysteinAmundsen/toolbox/commit/933c746741d7aacd471cae98c4a9abe3d156d41e))

## [1.26.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.25.2...grid-1.26.0) (2026-03-17)

### Features

- **grid:** add conditional editing via editable function and rowEditable ([a5c814e](https://github.com/OysteinAmundsen/toolbox/commit/a5c814e7e86d6470fc0829028521135c7fe4dd70))

### Bug Fixes

- **grid:** support Shift+keyboard selection in row mode ([44f2da4](https://github.com/OysteinAmundsen/toolbox/commit/44f2da421cc406d2e54793e6db73d2f68b052b3d))

## [1.25.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.25.1...grid-1.25.2) (2026-03-17)

### Bug Fixes

- **grid,grid-react,grid-vue:** plug memory leaks in adapters, cache, and global handlers ([c69c86d](https://github.com/OysteinAmundsen/toolbox/commit/c69c86d1a93d2653a45832c28021a40e5b1563c8))
- **grid:** inline diagnostics into plugin bundles and add doc cross-links to errors.mdx ([348ecd5](https://github.com/OysteinAmundsen/toolbox/commit/348ecd5cd5a12458828008188ec19dd5fcb4f277))

### Performance Improvements

- **grid:** cache hook checks, eliminate allocations in hot paths, O(1) row lookup ([7b3e2d8](https://github.com/OysteinAmundsen/toolbox/commit/7b3e2d896db68d0a45779bfd0b2b5b3090b3410d))

## [1.25.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.25.0...grid-1.25.1) (2026-03-16)

### Bug Fixes

- lint error ([7afaf44](https://github.com/OysteinAmundsen/toolbox/commit/7afaf4407d40a092df865bc8fa3d5be17ecada05))

### Enhancements

- **grid,grid-react,grid-vue,grid-angular:** allow columnGroups and per-group renderer in plugin config ([91960a9](https://github.com/OysteinAmundsen/toolbox/commit/91960a9ae1c5920abcc5ceed30f3c5f94a19ca3e))

## [1.25.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.24.2...grid-1.25.0) (2026-03-15)

### Features

- **grid:** add async overloads to queryGrid for safe post-upgrade access ([ad1de81](https://github.com/OysteinAmundsen/toolbox/commit/ad1de8126d794afd51b352e398ba502d85e1bac8))
- **grid:** add keyboard navigation to context menu plugin ([a0a089a](https://github.com/OysteinAmundsen/toolbox/commit/a0a089a92ecab980a219ba2284cd7ada34be6060))
- **grid:** implement missing ARIA accessibility features ([2de584e](https://github.com/OysteinAmundsen/toolbox/commit/2de584eb425bf9138b951d9a1cc4b08ebdb0398c))
- **grid:** include grid element ID in validation error messages ([4491460](https://github.com/OysteinAmundsen/toolbox/commit/4491460614278e69d1fd50e445efa89714fe6df2))

### Bug Fixes

- **grid:** bundle core/internal utils into plugins instead of externalizing ([2800011](https://github.com/OysteinAmundsen/toolbox/commit/2800011976aeaa6330c927892d4aa63d8912731d))
- **grid:** fix touch scroll + responsive card height alignment ([b39b035](https://github.com/OysteinAmundsen/toolbox/commit/b39b035b74df0647c749dd953e374eba53172501))
- **grid:** narrow externalizeCore exclusion to core/internal/utils only ([c57d52e](https://github.com/OysteinAmundsen/toolbox/commit/c57d52e7d186b3ccb3e815456e77c5a82a3c0080))
- **grid:** normalize string returns in rowClass/cellClass callbacks ([1057db8](https://github.com/OysteinAmundsen/toolbox/commit/1057db8fe467db3c74b17c517899a1cf51e033aa))
- **grid:** preserve API-registered header content across config rebuilds ([754dc7b](https://github.com/OysteinAmundsen/toolbox/commit/754dc7b42dacf6c533aea57e49287e16047c1431))
- **grid:** preserve open panel content across full shell re-renders ([bbdec39](https://github.com/OysteinAmundsen/toolbox/commit/bbdec39015414a7c52aedd61d72626c3525129e4))
- **grid:** prevent browser from hijacking touch scroll gestures on mobile ([6db4262](https://github.com/OysteinAmundsen/toolbox/commit/6db42621fecbae1d89303e224722cd09eccfb6a7))
- **grid:** re-render shell when tool panel position changes ([bb47b62](https://github.com/OysteinAmundsen/toolbox/commit/bb47b629789d03629aaf571150a235f26deec8c0))
- **grid:** restore tool panel content after shell refresh and fix z-index stacking ([2d9bdc7](https://github.com/OysteinAmundsen/toolbox/commit/2d9bdc74102c0265119472ac7e1ace9dc00fa19b))
- **grid:** use single chevron icon with CSS rotation for accordion animation ([1713217](https://github.com/OysteinAmundsen/toolbox/commit/1713217b182e7ad765ade47dabd95a5b1f960afe))

### Enhancements

- **grid-angular:** migrate addEventListener to .on() API ([0592112](https://github.com/OysteinAmundsen/toolbox/commit/059211291721f450ba51c4a9bd8699297cc0866b))
- **grid-react:** migrate addEventListener to .on() API ([24ff2b2](https://github.com/OysteinAmundsen/toolbox/commit/24ff2b21dad39cc03f648e8365be5c4634190b6e))
- **grid:** add data-change event for row data notifications ([b94c4bc](https://github.com/OysteinAmundsen/toolbox/commit/b94c4bc971097fa66e5dfd7902a9d6842ddee413))

## [1.24.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.24.1...grid-1.24.2) (2026-03-14)

### Bug Fixes

- **grid:** close context menu on scroll and ensure cross-grid exclusivity ([135e20c](https://github.com/OysteinAmundsen/toolbox/commit/135e20c74799e6ba404b640b5a08ff055aeb98dd))
- **grid:** fix column reorder FLIP animation with async row rendering ([f106993](https://github.com/OysteinAmundsen/toolbox/commit/f1069939138af08bdb2377d0091fdc52e87a2150))
- **grid:** implement groupHeaderRenderer config (was dead API surface) ([0fa419c](https://github.com/OysteinAmundsen/toolbox/commit/0fa419c9b2d14909386d0bdd10fae7c33ae7b2e7))

## [1.24.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.24.0...grid-1.24.1) (2026-03-13)

### Bug Fixes

- **docs:** fix responsive manual control demo — get plugin lazily in click handlers ([1038d67](https://github.com/OysteinAmundsen/toolbox/commit/1038d6782e2a840d1b4fb23b7b3e9b890b4dc26f))
- **grid:** fix row reorder drag handles blocked by mousedown preventDefault ([177c075](https://github.com/OysteinAmundsen/toolbox/commit/177c0750ee9c3822caa0a9a0bd3fdd552398996c))
- **grid:** prevent row height oscillation from mixed-height content ([24ac596](https://github.com/OysteinAmundsen/toolbox/commit/24ac596f870a64c546cf7915d563229d97ca2fe4))

## [1.24.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.23.4...grid-1.24.0) (2026-03-12)

### Features

- **grid:** add declarative features API for plugin configuration ([94fa3b4](https://github.com/OysteinAmundsen/toolbox/commit/94fa3b4fcfafb80f562d3458f369bfe9c5763b17))

## [1.23.4](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.23.3...grid-1.23.4) (2026-03-11)

### Bug Fixes

- **docs:** remove duplicate h1 headers from all pages ([ae24f73](https://github.com/OysteinAmundsen/toolbox/commit/ae24f73a2399551f2812ee8b6d65ba3dcf943357))
- **grid-angular:** use getPluginByName in adapter features ([acfb512](https://github.com/OysteinAmundsen/toolbox/commit/acfb5128d324ef9abed16902d609d25da99df0cb))
- **grid-react:** use getPluginByName in adapter features ([69d00bf](https://github.com/OysteinAmundsen/toolbox/commit/69d00bf7399e0b30f6fc5c54986482d9bc2ab52f))
- **grid-vue:** use getPluginByName in adapter features and composable ([f51808b](https://github.com/OysteinAmundsen/toolbox/commit/f51808bc9aa8b021cb30c07b675c7475c3e714f5))
- **grid:** recommend getPluginByName over getPlugin in docs and examples ([042b58b](https://github.com/OysteinAmundsen/toolbox/commit/042b58b2e429dc9cb7f4f278cbdd206d72b30ca3))

## [1.23.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.23.2...grid-1.23.3) (2026-03-08)

### Bug Fixes

- **grid:** column group header spans over interleaved utility columns ([49c5b59](https://github.com/OysteinAmundsen/toolbox/commit/49c5b592cf445338b8c96b6076e8266cab4bffc1))
- **grid:** hidden columns CSS specificity in responsive card mode ([f759d32](https://github.com/OysteinAmundsen/toolbox/commit/f759d32cd93f12773d91241afef1a415e57a33fb))
- **grid:** import FOCUSABLE_EDITOR_SELECTOR locally in editing plugin ([007cfc2](https://github.com/OysteinAmundsen/toolbox/commit/007cfc293d86eeeea228a3f1df61c3d136c26d29))

## [1.23.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.23.1...grid-1.23.2) (2026-03-03)

### Bug Fixes

- **grid:** Prevent focus recursion in editing plugin ([3485802](https://github.com/OysteinAmundsen/toolbox/commit/3485802c101401b28e759cfeab647e9ed84689b6))
- **grid:** recognize grid edit mode in ensureCellVisible focus logic ([23fad26](https://github.com/OysteinAmundsen/toolbox/commit/23fad263d2dcf92194b7b2dc9f2c9171682c6035))
- **grid:** revert cell value on Escape in grid editing mode ([ce1fc3c](https://github.com/OysteinAmundsen/toolbox/commit/ce1fc3c6ba35f5afe4984aa45667943e82a639fb))
- **grid:** support in operator in filter panel excludedValues ([8641e92](https://github.com/OysteinAmundsen/toolbox/commit/8641e92cbc56143575f15a39fcfb4f1c3fe7cbaa))

## [1.23.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.23.0...grid-1.23.1) (2026-03-02)

### Bug Fixes

- **grid:** make filter column-state integration consistent via trackColumnState ([7d9e067](https://github.com/OysteinAmundsen/toolbox/commit/7d9e0670175593edf80da11c02f9f5d7dbad2df6))

## [1.23.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.22.1...grid-1.23.0) (2026-02-27)

### Features

- **grid:** add nullable column config for editing plugin ([af1af5e](https://github.com/OysteinAmundsen/toolbox/commit/af1af5e0447fbbc04b22f160b83d7fbf7c0fb4d0))
- **grid:** add tbw-row-dirty/tbw-row-new CSS classes for dirty tracking ([bb5f653](https://github.com/OysteinAmundsen/toolbox/commit/bb5f653297ca304793f39c83091eddeec2afa16b))
- **grid:** add transaction API to UndoRedoPlugin for compound undo/redo ([b9d4132](https://github.com/OysteinAmundsen/toolbox/commit/b9d41326344969f8ba27542685833da5af8b5694))
- **grid:** auto-mark inserted rows as new in dirty tracking ([7b9d130](https://github.com/OysteinAmundsen/toolbox/commit/7b9d1302088d90a2bdfa07cf328166658fdab040))
- **grid:** expose baseline API on EditingPlugin (hasBaseline, baselines-captured event) ([d91a59f](https://github.com/OysteinAmundsen/toolbox/commit/d91a59f3be8f0ed566e38cb5cfa7de0f61525645))
- **grid:** implement dirty tracking in EditingPlugin ([ccb7756](https://github.com/OysteinAmundsen/toolbox/commit/ccb77568f6e6ae7127769b03f219f86218d15225))

### Bug Fixes

- **grid, grid-angular:** preserve focus on undo/redo and notify editors of external value changes ([596442a](https://github.com/OysteinAmundsen/toolbox/commit/596442ad2e7a137c2e6c6e35dbfa274ff372c80a))
- **grid:** mark adapter editors as managed when factory returns void ([e900a2d](https://github.com/OysteinAmundsen/toolbox/commit/e900a2d8a78ca41e16f6cc13696ad648dfb2edc6))
- **grid:** prevent updateRow from re-sorting on insertRow ([cf292a7](https://github.com/OysteinAmundsen/toolbox/commit/cf292a7088a1b3fce2452fcdb75ed10e7409ff84))
- **grid:** undo/redo during active editing — preventDefault, suppress feedback, focus cell ([3170b57](https://github.com/OysteinAmundsen/toolbox/commit/3170b57900fe8c8fab28f324dcda1546ea6ca5db))
- **grid:** use deep comparison for dirty tracking baselines ([56eef98](https://github.com/OysteinAmundsen/toolbox/commit/56eef98270befd2a87fc5e114103d3aeacc2bb32))
- **grid:** use updateRow in UndoRedoPlugin for active editor sync ([1e2d537](https://github.com/OysteinAmundsen/toolbox/commit/1e2d5372a4dbd2d0cecb84aa6768175ffe953150))

## [1.22.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.22.0...grid-1.22.1) (2026-02-25)

### Bug Fixes

- **grid:** click-outside commit regression from containsFocus check ([addb4dc](https://github.com/OysteinAmundsen/toolbox/commit/addb4dca5085035eec6834dc70b64761ed346754))

## [1.22.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.21.2...grid-1.22.0) (2026-02-25)

### Features

- **grid:** add external focus container registry and focusTrap option ([66cb973](https://github.com/OysteinAmundsen/toolbox/commit/66cb9732d8450a864bac570f9baa833aeff3f342))
- **grid:** make getPluginByName type-safe and preferred plugin access method ([a69afef](https://github.com/OysteinAmundsen/toolbox/commit/a69afef45c5ccdf976e5d4c3286bd36f7d402cc4))

### Bug Fixes

- **grid,grid-angular:** stabilize overlay editor lifecycle during resize-triggered re-renders ([e1da999](https://github.com/OysteinAmundsen/toolbox/commit/e1da99942d0d5b9b72e5bbabea58200db1e3e97d))

## [1.21.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.21.1...grid-1.21.2) (2026-02-24)

### Bug Fixes

- **grid,grid-angular:** flush managed editors before clearing edit state ([#142](https://github.com/OysteinAmundsen/toolbox/issues/142)) ([52b74e6](https://github.com/OysteinAmundsen/toolbox/commit/52b74e6700a28b95c108de2b9e2949a048eba06e))
- **grid:** include blank rows in set-filter panel for all columns ([a607259](https://github.com/OysteinAmundsen/toolbox/commit/a607259deb8566c6c11b0b5e0e943c8f773f5432))

### Enhancements

- **grid:** add optional valueTo parameter to applySetFilter for metadata passthrough ([5980e7a](https://github.com/OysteinAmundsen/toolbox/commit/5980e7a1bd7ddd83b13e6f0cc2ae6c85f8bf872f))
- **grid:** offer `currentFilter` property to custom filterPanelRenderers so that they can pre-set values to currently set filters ([3b407b5](https://github.com/OysteinAmundsen/toolbox/commit/3b407b5e16e15604f5ef6729c6f6eb28587b4790))

### Performance Improvements

- **grid:** switch to terser minification, strip CSS comment from bundle ([89f1131](https://github.com/OysteinAmundsen/toolbox/commit/89f1131cb67a8be87ebd20d8322e6b2c58105447))

## [1.21.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.21.0...grid-1.21.1) (2026-02-24)

### Bug Fixes

- **grid:** correct sideEffects paths to match published package structure ([c62c2f7](https://github.com/OysteinAmundsen/toolbox/commit/c62c2f713decd56a221fe683dcab6beacb416273))

## [1.21.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.20.0...grid-1.21.0) (2026-02-23)

### Features

- **grid:** auto-animate insertRow/removeRow, return Promises from animateRow ([19980c8](https://github.com/OysteinAmundsen/toolbox/commit/19980c844fe367d9d91d68f03481a8545bc31d45))

### Bug Fixes

- **grid:** clear stale core \_sortState when MultiSortPlugin owns sorting ([4022d79](https://github.com/OysteinAmundsen/toolbox/commit/4022d79b094c6c0a558bd41e421a7138bb61254d))

## [1.20.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.19.3...grid-1.20.0) (2026-02-23)

### Features

- **grid:** add suspendProcessing() API and restore core sort in rebuildRowModel ([0fede1f](https://github.com/OysteinAmundsen/toolbox/commit/0fede1f50ad346d5761cf2c6030e4d8c3979ffff))

### Bug Fixes

- **grid:** use visible-column index when resolving columns from data-col ([1034a8a](https://github.com/OysteinAmundsen/toolbox/commit/1034a8a84d0eb9558ac5d1e410f37666589ac38c))

## [1.19.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.19.2...grid-1.19.3) (2026-02-22)

### Bug Fixes

- **grid,grid-angular,grid-react,grid-vue:** add typesVersions for Jest/CommonJS type resolution ([#137](https://github.com/OysteinAmundsen/toolbox/issues/137)) ([cfdf327](https://github.com/OysteinAmundsen/toolbox/commit/cfdf3271916225926d27842569c0dbfdb0fb986c))

## [1.19.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.19.1...grid-1.19.2) (2026-02-21)

### Bug Fixes

- **grid:** plug memory leaks in framework adapter lifecycle ([0612c88](https://github.com/OysteinAmundsen/toolbox/commit/0612c8820441fd73caf725cff75dd68422eceedf))

### Performance Improvements

- **grid:** avoid destroying framework renderers on rows-only updates ([c233dc7](https://github.com/OysteinAmundsen/toolbox/commit/c233dc776dc7114b124373dc16df7f441d156665))

## [1.19.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.19.0...grid-1.19.1) (2026-02-20)

### Enhancements

- **grid:** add multiSelect option to SelectionPlugin ([3a684b5](https://github.com/OysteinAmundsen/toolbox/commit/3a684b5447272c64f9c503e99c074f58a85c4578))

## [1.19.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.18.0...grid-1.19.0) (2026-02-20)

### Features

- **grid, grid-angular, grid-react, grid-vue:** add getSelectedRows() to SelectionPlugin ([a0bb977](https://github.com/OysteinAmundsen/toolbox/commit/a0bb977f5e623149dc6a1b5a8f71aeeccc6466e5))

## [1.18.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.17.0...grid-1.18.0) (2026-02-20)

### Features

- **grid:** add BLANK_FILTER_VALUE sentinel, selected map, and batch unique extraction ([1a40c05](https://github.com/OysteinAmundsen/toolbox/commit/1a40c056bf4e86c37442cf9f2fd454392e24c7cd))
- **grid:** add filterValue column extractor for complex cell filtering ([5944a45](https://github.com/OysteinAmundsen/toolbox/commit/5944a452df59b97b32565b5fe65c07ced0790a37))

### Bug Fixes

- **grid:** harden EditingPlugin row resolution against stale indices ([0208b15](https://github.com/OysteinAmundsen/toolbox/commit/0208b158278874d3ffee1d80e1152682130a6fc1))
- **grid:** keep focus on grid element during keyboard navigation ([2d3c44a](https://github.com/OysteinAmundsen/toolbox/commit/2d3c44a79d066271fc0d8250e1055d5f44f8155f))

### Enhancements

- **grid:** add data-type attribute to header cells ([b57b873](https://github.com/OysteinAmundsen/toolbox/commit/b57b873e4d06a39ba2426b1ff41d31956b626697))
- **grid:** use column format function in filter panel display values ([d1f284c](https://github.com/OysteinAmundsen/toolbox/commit/d1f284c1777e47514a6b1ecd9daec3f454c3018d))

## [1.17.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.16.1...grid-1.17.0) (2026-02-18)

### Features

- **grid:** add closeOnClickOutside option for tool panel sidebar ([20e3c59](https://github.com/OysteinAmundsen/toolbox/commit/20e3c595970c428781b85a675370d156f191dfe2))

### Bug Fixes

- **grid:** fix stale sort indicators by enriching click events with column object ([b0a79a5](https://github.com/OysteinAmundsen/toolbox/commit/b0a79a5bd0df090211e155f7473133ebc51ba241))

## [1.16.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.16.0...grid-1.16.1) (2026-02-17)

### Bug Fixes

- **grid:** ensure grid retains DOM focus for keyboard shortcuts after cell clicks ([ffba5a6](https://github.com/OysteinAmundsen/toolbox/commit/ffba5a6069112e1e2529337ffd38375f3076c317))

## [1.16.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.15.0...grid-1.16.0) (2026-02-16)

### Features

- **grid:** render context menu shortcuts as kbd key combos ([a223915](https://github.com/OysteinAmundsen/toolbox/commit/a2239153c2a3aa2a512b7cd95920e19d98f8a8ac))
- **grid:** support shortcut key combos in context menu items ([c0342c9](https://github.com/OysteinAmundsen/toolbox/commit/c0342c9578adf3d3a0b51abf89caf0281d5bb209))

### Bug Fixes

- **grid:** allow ArrowUp/Down to reach editors in grid edit mode ([05fa7c4](https://github.com/OysteinAmundsen/toolbox/commit/05fa7c4877d4a9e9c0bd18ca838de3505e8cdd89))
- **grid:** check onBeforeEditClose for Escape in grid edit mode ([846ac39](https://github.com/OysteinAmundsen/toolbox/commit/846ac39b340e2e036ccec0de5b84019725b5def7))
- **grid:** handle null values correctly in set filter operators (in/notIn) ([12a34dd](https://github.com/OysteinAmundsen/toolbox/commit/12a34ddfec83540447ec96b6eb819bb20dc16e82))
- **grid:** ignore modified Enter key in editing keyboard handler ([fc2f0ab](https://github.com/OysteinAmundsen/toolbox/commit/fc2f0abe31f205ede1f440754e34f35c93cb8060))
- **grid:** preserve editors in grid edit mode on row reference change ([04d21dc](https://github.com/OysteinAmundsen/toolbox/commit/04d21dc205e20cf53b9b8df9dc570b5abadc3386))
- **grid:** prevent editor memory leak via releaseCell lifecycle hook ([00d2ef5](https://github.com/OysteinAmundsen/toolbox/commit/00d2ef5a1803a5329713a728f031a466c9d7d824))
- **grid:** support string widths (%, fr) in column template ([99357d9](https://github.com/OysteinAmundsen/toolbox/commit/99357d938a3cc79675de3fe1be9caad26d8e5861))

## [1.15.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.14.1...grid-1.15.0) (2026-02-15)

### Features

- **grid:** add F2 keyboard shortcut for single-cell editing ([836dd15](https://github.com/OysteinAmundsen/toolbox/commit/836dd1591f2f6d68583a8e15df49afa46f5d48fd))
- **grid:** add group drag-and-drop in visibility panel ([67db4f6](https://github.com/OysteinAmundsen/toolbox/commit/67db4f69d723ef8fcf8c71f3e9e1cb6dba5a2ae6))
- **grid:** add plugin-contributed header context menu items ([229d7d8](https://github.com/OysteinAmundsen/toolbox/commit/229d7d84bb9a3d4dac21714a6e25f4e076bd12f5))
- **grid:** grouped visibility panel via plugin query collaboration ([a13290b](https://github.com/OysteinAmundsen/toolbox/commit/a13290b04d0cdcc5e0058955d31cff3d23fb4918))
- **grid:** reorder columns to grid edges on pin/unpin with position restore ([77aa826](https://github.com/OysteinAmundsen/toolbox/commit/77aa826e5160f646e3f843f93682da3362291e76))

### Bug Fixes

- **grid:** collapse duplicate context menu separators and align icon placeholders ([b2e0465](https://github.com/OysteinAmundsen/toolbox/commit/b2e04655b6a73d0053aefe78ca0edcc4a6ca3629))
- **grid:** fix test failures and update docs to use pinned property ([295a6c8](https://github.com/OysteinAmundsen/toolbox/commit/295a6c8dc0346ff1de700eca81b49732b17a17c0))
- **grid:** preserve column order when toggling visibility ([91889c5](https://github.com/OysteinAmundsen/toolbox/commit/91889c5c20dc1509780682a329255777cb91b367))
- **grid:** use part attribute selector for header context menu ([7f92ee9](https://github.com/OysteinAmundsen/toolbox/commit/7f92ee902bbd3a260aa3f0f8943659f912e1a786))

## [1.14.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.14.0...grid-1.14.1) (2026-02-12)

### Bug Fixes

- **grid:** invalidate filter cache when upstream plugins change row order ([c0bb985](https://github.com/OysteinAmundsen/toolbox/commit/c0bb985f75aa63a07581654ae325d2e01f6e8273))
- **grid:** selection plugin should not react to ctrl+a when editing. ([a9f5d57](https://github.com/OysteinAmundsen/toolbox/commit/a9f5d578aee5db3e6138d8c49027aaec9dc141cb))
- **grid:** use real DOM elements for row loading spinner ([7cd2e4a](https://github.com/OysteinAmundsen/toolbox/commit/7cd2e4a3a660bacf93da53f63838b0bd30eca9f1))

### Enhancements

- **grid:** add "show only blank" option to date filter panel ([f6603c4](https://github.com/OysteinAmundsen/toolbox/commit/f6603c4d0ea23d761e992c534dd091191491041a))

## [1.14.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.13.0...grid-1.14.0) (2026-02-11)

### Features

- **grid:** add fullWidth support to pinned rows plugin ([1c78d13](https://github.com/OysteinAmundsen/toolbox/commit/1c78d13a6f54fcb46fb8a328c02f14a149047d2d))
- **grid:** add onValueChange to editors for cascade reactivity ([c2be2b3](https://github.com/OysteinAmundsen/toolbox/commit/c2be2b33ac2b65c0801780b88133b5ce17dc8ddf))
- **grid:** bridge filterPanelRenderer in framework adapters ([a526b28](https://github.com/OysteinAmundsen/toolbox/commit/a526b28493d7bbc67d2f7c4397f6d844b8a91e64))
- **grid:** expose programmatic copy API with column/row options and extract shared data-collection utility ([b447d56](https://github.com/OysteinAmundsen/toolbox/commit/b447d56f40803852cbcd71fa45462157f1186db3))
- **grid:** support dynamic label function in fullWidth aggregation rows ([fb57ab1](https://github.com/OysteinAmundsen/toolbox/commit/fb57ab18e9f8a332a1888b943afbd3419fb0289e))
- **grid:** sync context-menu selection with query system + tests + docs ([800c344](https://github.com/OysteinAmundsen/toolbox/commit/800c34469b85e80fca64d6cfa4e9c9c09dcefd88))

### Bug Fixes

- **grid:** null-safe the row animations api ([064467b](https://github.com/OysteinAmundsen/toolbox/commit/064467b83a2c5c66d8973f8a589c424ce1728830))
- **grid:** selection plugin should not hijack Esc when editing is in progress. ([2f7d568](https://github.com/OysteinAmundsen/toolbox/commit/2f7d56829df78639077e12b3eb94faed25c89931))

### Enhancements

- **grid:** add more extensibility for css using varialbes ([fdb0b45](https://github.com/OysteinAmundsen/toolbox/commit/fdb0b45cd795e978726050960695494308862b68))

## [1.13.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.12.1...grid-1.13.0) (2026-02-10)

### Features

- **grid:** add multi-select for row mode with Shift/Ctrl click and checkbox column ([0f2f572](https://github.com/OysteinAmundsen/toolbox/commit/0f2f572570441d4e79e66f89fac114f1faa94c02))

### Bug Fixes

- **grid,themes:** render selection borders inside cell padding box and fix Bootstrap focus variables ([3a04a86](https://github.com/OysteinAmundsen/toolbox/commit/3a04a866bbc445d531cafb283cabe3e91e735993))
- **grid:** added missing events for editing ([00e1ec4](https://github.com/OysteinAmundsen/toolbox/commit/00e1ec48706cfc3580b0252f78798aea70f21737))
- **grid:** improved the material theme ([44141b0](https://github.com/OysteinAmundsen/toolbox/commit/44141b012b02e1dc7f89eb62e86b9ff9787b51a5))
- **grid:** merge contiguous row selections into minimal ranges ([f7fcb49](https://github.com/OysteinAmundsen/toolbox/commit/f7fcb49d322ce1a1bfc2ca5b26650e5ea50b4c7c))
- **grid:** preserve newline characters on built-in text editors ([31d5274](https://github.com/OysteinAmundsen/toolbox/commit/31d5274bde6e3f6260ddc164966dc14222272595))
- **grid:** preserve null on blur for built-in text editor ([73461f3](https://github.com/OysteinAmundsen/toolbox/commit/73461f3713dca3d7596f20ad3b96391fe929330d))
- **grid:** sync selection state to focus ([99e467e](https://github.com/OysteinAmundsen/toolbox/commit/99e467e2cba6b07281c4dcb596c492d3772bf966))
- **theme:** improved the bootstrap theme ([f9b28ca](https://github.com/OysteinAmundsen/toolbox/commit/f9b28cacc7400db0c72b63a7f8ea0dcd966b9b01))

### Performance Improvements

- **grid:** reduce core bundle via import hint generation and sanitize deduplication ([87f2f58](https://github.com/OysteinAmundsen/toolbox/commit/87f2f5878e3d63cf5e12f72e0e73a86714d0573a))

## [1.12.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.12.0...grid-1.12.1) (2026-02-09)

### Bug Fixes

- **grid:** apply group-end class via afterCellRender hook for scroll ([6bd7f76](https://github.com/OysteinAmundsen/toolbox/commit/6bd7f76bab32fd5a9b57a91d458611225fbca863))
- **grid:** enable variable heights when plugins are added after connectedCallback ([7bf4a3b](https://github.com/OysteinAmundsen/toolbox/commit/7bf4a3bd983d5fbf903b6c4b76d21d9dbbb9fbea))
- **grid:** re-setup scroll listeners when scroll plugins added dynamically ([5a8a98b](https://github.com/OysteinAmundsen/toolbox/commit/5a8a98b6906b3eabb9dadd10af2534dabe106475))
- **grid:** target .tbw-grid-root in ContextMenuPlugin instead of children[0] ([2ebee96](https://github.com/OysteinAmundsen/toolbox/commit/2ebee964002eeee7b19dd4eafb9a4029514c7695))

### Performance Improvements

- **grid:** optimize scroll rendering and fix master-detail height measurement ([0f5865d](https://github.com/OysteinAmundsen/toolbox/commit/0f5865d0d434f302752061395a2c9c0e03be824f))

## [1.12.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.11.0...grid-1.12.0) (2026-02-07)

### Features

- **grid:** implement grid editing mode via afterCellRender hook ([8f1ee4e](https://github.com/OysteinAmundsen/toolbox/commit/8f1ee4e79be4eac584f1038336ccc57b0e72fc0f))
- **grid:** implement variable row height virtualization ([#55](https://github.com/OysteinAmundsen/toolbox/issues/55)) ([#119](https://github.com/OysteinAmundsen/toolbox/issues/119)) ([5b4efb7](https://github.com/OysteinAmundsen/toolbox/commit/5b4efb79f064e40ee3ed098805f5c7e655a6fc93))

### Bug Fixes

- **grid:** Allow escaping editing mode for fully editable grids ([524a56d](https://github.com/OysteinAmundsen/toolbox/commit/524a56d2ce55d6541cd6805d01a4bad14cb2c58f))
- **grid:** ensure output dirs exist before parallel plugin builds ([ed153c0](https://github.com/OysteinAmundsen/toolbox/commit/ed153c015739adef173292174dea7d5e73ef9d45))
- **grid:** handle empty arrays in min/max aggregators ([53f304c](https://github.com/OysteinAmundsen/toolbox/commit/53f304ca34b67a3c50efb16bcc8a9324e7d08e6e))
- **grid:** preserve toolbar buttons across full re-renders ([80a3496](https://github.com/OysteinAmundsen/toolbox/commit/80a3496523b8064b4bcb0fbe9c5bb40899037d1a))

### Performance Improvements

- **grid:** prevent scrollbar jumpiness by caching scroll height ([60a47b6](https://github.com/OysteinAmundsen/toolbox/commit/60a47b6d44a1063d629270800af3563b41db38fc))

## [1.11.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.10.1...grid-1.11.0) (2026-02-06)

### Features

- **grid,grid-angular,grid-react,grid-vue:** add onBeforeEditClose callback for overlay support ([6a83c02](https://github.com/OysteinAmundsen/toolbox/commit/6a83c02a09ab357d6d2d876f8635c4948f8352a7))

### Bug Fixes

- **grid-angular:** looser typing for editor params allowing custom editors to have more flexibility ([94993d9](https://github.com/OysteinAmundsen/toolbox/commit/94993d923ee26241231c6c53aaffbe84f3fae7c9))
- **grid-angular:** return undefined from createEditor when no template exists ([63866eb](https://github.com/OysteinAmundsen/toolbox/commit/63866ebd24e208639fa9aa8474ada04c0a46d3bf))
- **grid-angular:** sync FormArray content changes & pass Space to editors ([963072f](https://github.com/OysteinAmundsen/toolbox/commit/963072f9f29ebf824230fbaa590013c85c91e112))
- **grid:** add missing exports ([6f3086f](https://github.com/OysteinAmundsen/toolbox/commit/6f3086f2e29454d9f61ff5c2bdcf1085f87b9576))
- **grid:** block grid keyboard navigation when onBeforeEditClose returns false ([97fb2ba](https://github.com/OysteinAmundsen/toolbox/commit/97fb2ba6da641030993735fcb99a02fcbea82046))
- **grid:** ensure Tab navigation scrolls focused cell into view while editing ([1d5ee61](https://github.com/OysteinAmundsen/toolbox/commit/1d5ee61f9e237df71547e90d2adc7c1f428913dd))
- **grid:** skip DOM input reading for framework-managed editors ([88f6770](https://github.com/OysteinAmundsen/toolbox/commit/88f6770c6f1633840cf21f7faaf15ceac1c2b6b1))

## [1.10.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.10.0...grid-1.10.1) (2026-02-04)

### Bug Fixes

- **grid:** apply typeDefaults to columns at config merge time ([ecb6324](https://github.com/OysteinAmundsen/toolbox/commit/ecb6324280e5c97312726a192505aeb85e5fce7a))

## [1.10.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.9.2...grid-1.10.0) (2026-02-03)

### Features

- **grid:** add cell validation and cancelable row-commit ([d8cc9ac](https://github.com/OysteinAmundsen/toolbox/commit/d8cc9ac6f2b59004a7678f226951633df7ac848a))

### Bug Fixes

- **grid:** add missing typed addEventListener overloads for grid events ([e7cd0cd](https://github.com/OysteinAmundsen/toolbox/commit/e7cd0cdcdf40aa8359a96efac592939ede6b11d0))
- **grid:** animate row by comparing snapshot to current value on edit close ([90615d6](https://github.com/OysteinAmundsen/toolbox/commit/90615d601acd363e5eefe4f901a716894a877b5a))
- **grid:** preserve numeric type for custom column types during edit commit ([b7cadd8](https://github.com/OysteinAmundsen/toolbox/commit/b7cadd8f79a4c94c36af07f3412f528b6ae9978e))
- **grid:** preserve string date type during edit to prevent false change detection ([6fd28fd](https://github.com/OysteinAmundsen/toolbox/commit/6fd28fdc3603a3540110291911ece2787f1b8bb9))

## [1.9.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.9.1...grid-1.9.2) (2026-02-03)

### Bug Fixes

- **grid:** column virtualization scrolling and add requestColumnsRender API ([9b3c67b](https://github.com/OysteinAmundsen/toolbox/commit/9b3c67bd333ffb050f0b98498beeae00d7d40991))

## [1.9.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.9.0...grid-1.9.1) (2026-02-02)

### Bug Fixes

- **grid:** clip resize handle on last column to prevent horizontal overflow ([bbbd891](https://github.com/OysteinAmundsen/toolbox/commit/bbbd8912660142e43240ec9b6ec88fbe60c491cf))

## [1.9.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.8.0...grid-1.9.0) (2026-02-01)

### Features

- **grid:** 71 rtl right to left support ([#109](https://github.com/OysteinAmundsen/toolbox/issues/109)) ([89624c1](https://github.com/OysteinAmundsen/toolbox/commit/89624c1c1273104b096109a32c1dde30db77bf3b))

### Bug Fixes

- **grid:** apply typeDefaults format function correctly in cell rendering ([70b0b50](https://github.com/OysteinAmundsen/toolbox/commit/70b0b506dd5bab17b762b9b9d70532d7225b854e))
- **grid:** fix missing light DOM configuration support to ResponsivePlugin ([82820aa](https://github.com/OysteinAmundsen/toolbox/commit/82820aa434599b78cddea2181e20258dfa644b2d))

## [1.8.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.7.0...grid-1.8.0) (2026-02-01)

### Features

- **grid:** [#83](https://github.com/OysteinAmundsen/toolbox/issues/83) plugin event bus query system ([#107](https://github.com/OysteinAmundsen/toolbox/issues/107)) ([881c296](https://github.com/OysteinAmundsen/toolbox/commit/881c296809a75ab2b27f4e89c33b87ed08a4b520))
- **grid:** add grid-wide resizable toggle ([483d0f8](https://github.com/OysteinAmundsen/toolbox/commit/483d0f8974510097e5518d4fea5507f82f8b4007))

## [1.7.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.6.2...grid-1.7.0) (2026-01-30)

### Features

- **grid:** [#96](https://github.com/OysteinAmundsen/toolbox/issues/96) - add loading UX with grid, row, and cell loading states ([dde4385](https://github.com/OysteinAmundsen/toolbox/commit/dde43857e2d5be85f104b07d1fb77dda90804db4))

## [1.6.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.6.1...grid-1.6.2) (2026-01-29)

### Bug Fixes

- **grid:** remove duplicate header from number/date filter panels ([24978a3](https://github.com/OysteinAmundsen/toolbox/commit/24978a38ea88ddba9e33a5a2dadb0872d723b2ca))

## [1.6.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.6.0...grid-1.6.1) (2026-01-28)

### Bug Fixes

- **grid:** fix pivot collapse-all bug and add row reorder animation ([b12b809](https://github.com/OysteinAmundsen/toolbox/commit/b12b8096836d1831102f7ce066e197b4356a846c))

### Enhancements

- **themes:** enhance built-in themes with polish and modern styling ([767229f](https://github.com/OysteinAmundsen/toolbox/commit/767229ff773e2220624b29440c33e152eff1b9fd))

## [1.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.5.0...grid-1.6.0) (2026-01-28)

### Features

- **grid:** add format to typeDefaults and filterPanelRenderer via plugin augmentation ([2be087e](https://github.com/OysteinAmundsen/toolbox/commit/2be087e78f10334b8a187c7883af589b255d2c53))
- **grid:** add gridConfig.filterable and gridConfig.selectable toggles ([8876b42](https://github.com/OysteinAmundsen/toolbox/commit/8876b42ea277f14b27dcb6d2e48d1e4e3b8c0315))

### Bug Fixes

- **grid,grid-angular,grid-react:** add sortable config and rename sorting to multiSort ([4522bfc](https://github.com/OysteinAmundsen/toolbox/commit/4522bfc71bebd3907e31932001c2cf19f7e0a257))
- **grid:** filterpanel should differentiate on column type ([2f4f174](https://github.com/OysteinAmundsen/toolbox/commit/2f4f174595791b0830cd530b42469d4c39c222e9))
- **grid:** respect `--tbw-filter-item-height` CSS variable in filtering panel ([98cca15](https://github.com/OysteinAmundsen/toolbox/commit/98cca154532a9abc881695ba641f3197221c245b))

## [1.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.4.0...grid-1.5.0) (2026-01-27)

### Features

- **grid-angular:** DX add tree-shakeable feature inputs and event outputs ([757f8de](https://github.com/OysteinAmundsen/toolbox/commit/757f8deafd34387b534914152b248b93da68a0a1))
- **grid-react:** Improving DX for react framework bridge ([#98](https://github.com/OysteinAmundsen/toolbox/issues/98)) ([19ab6ae](https://github.com/OysteinAmundsen/toolbox/commit/19ab6ae0816ae6d199a5b811bc7557a4e946ed05))
- **grid:** add accordion mode and full-width aggregators to GroupingRowsPlugin ([2cec469](https://github.com/OysteinAmundsen/toolbox/commit/2cec469ea98f2473aa142fec68c9391f6bdeba41))
- **grid:** expand defaultExpanded to support index, key, or array of keys ([bb37d21](https://github.com/OysteinAmundsen/toolbox/commit/bb37d214035d376da6feee68c7f539007438e043))

### Bug Fixes

- **grid:** defaultExpanded option now works in GroupingRowsPlugin ([0511b19](https://github.com/OysteinAmundsen/toolbox/commit/0511b19471f6e6da9d3162b9912b17c28d451ff1))

## [1.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.3.1...grid-1.4.0) (2026-01-26)

### Features

- **grid-angular:** [#80](https://github.com/OysteinAmundsen/toolbox/issues/80) angular reactive forms integration ([#94](https://github.com/OysteinAmundsen/toolbox/issues/94)) ([487118f](https://github.com/OysteinAmundsen/toolbox/commit/487118fc6fcc4e983cb727a282dca223d9b86fe7))
- **grid:** add gridAriaLabel and gridAriaDescribedBy config options ([a0c47a4](https://github.com/OysteinAmundsen/toolbox/commit/a0c47a43ff674f7ba398ee8e3e1cfe0505225868))
- **grid:** add PrintPlugin for print layout mode ([#70](https://github.com/OysteinAmundsen/toolbox/issues/70)) ([#93](https://github.com/OysteinAmundsen/toolbox/issues/93)) ([963b699](https://github.com/OysteinAmundsen/toolbox/commit/963b69977dd8fcefa53b7ecd1aa4b618d643aadf))
- **grid:** header renderers ([#81](https://github.com/OysteinAmundsen/toolbox/issues/81)) ([#91](https://github.com/OysteinAmundsen/toolbox/issues/91)) ([7b713bd](https://github.com/OysteinAmundsen/toolbox/commit/7b713bd1a199b832b51efc6ca87e437eaf0d0e6a))

## [1.3.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.3.0...grid-1.3.1) (2026-01-26)

### Bug Fixes

- **grid:** add theming CSS variables and filter icon config ([#87](https://github.com/OysteinAmundsen/toolbox/issues/87), [#88](https://github.com/OysteinAmundsen/toolbox/issues/88), [#89](https://github.com/OysteinAmundsen/toolbox/issues/89)) ([578d87d](https://github.com/OysteinAmundsen/toolbox/commit/578d87d1ed27003b42ff370974f20f7cf646637f))

## [1.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.2.0...grid-1.3.0) (2026-01-25)

### Features

- **grid:** add isSelectable callback for conditional selection ([#54](https://github.com/OysteinAmundsen/toolbox/issues/54)) ([#77](https://github.com/OysteinAmundsen/toolbox/issues/77)) ([4f5a381](https://github.com/OysteinAmundsen/toolbox/commit/4f5a3816d67b00d2d72ae3e26d2df95c8c50467f))
- **grid:** add Row Animation API (change/insert/remove) [#73](https://github.com/OysteinAmundsen/toolbox/issues/73) ([#78](https://github.com/OysteinAmundsen/toolbox/issues/78)) ([bda69f6](https://github.com/OysteinAmundsen/toolbox/commit/bda69f611cc0136173691f1bc98856fe983d8f25))
- **grid:** EditingPlugin uses row animation system for cell commits ([b7b5c97](https://github.com/OysteinAmundsen/toolbox/commit/b7b5c97c3f0e8d35f36806c7a83ec3bd8a2b8631))

### Bug Fixes

- **grid:** respect editable property during clipboard paste ([86d96ac](https://github.com/OysteinAmundsen/toolbox/commit/86d96acc9fbc40e39e981cc4a2fc3afb7d41c46c))

## [1.2.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.1.2...grid-1.2.0) (2026-01-24)

### Features

- **grid:** add afterCellRender plugin hook for efficient cell-level modifications ([48c0b62](https://github.com/OysteinAmundsen/toolbox/commit/48c0b6263070a7af63a0c6482d9826521055ff01))
- **grid:** add afterRowRender plugin hook for row-level modifications ([0dc27aa](https://github.com/OysteinAmundsen/toolbox/commit/0dc27aaec573159ee8cdab97192b512cd8f8c891))
- **grid:** add missing methods to PublicGrid interface for better DX ([d38f1b8](https://github.com/OysteinAmundsen/toolbox/commit/d38f1b84dee0e154a95112866328b460d5919e59))
- **grid:** add row-reorder plugin ([#75](https://github.com/OysteinAmundsen/toolbox/issues/75)) ([123294a](https://github.com/OysteinAmundsen/toolbox/commit/123294a492dd7389f38f06bfc1d51312c41eeeef))

### Bug Fixes

- **grid:** ensure column groups render after shell refresh ([70943ed](https://github.com/OysteinAmundsen/toolbox/commit/70943eddd25a690d9886ea900defc2a04ad1ebcf))
- **grid:** preserve tbw-grid-detail and tbw-grid-responsive-card in shell rebuild ([70943ed](https://github.com/OysteinAmundsen/toolbox/commit/70943eddd25a690d9886ea900defc2a04ad1ebcf))

## [1.1.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.1.1...grid-1.1.2) (2026-01-23)

### Bug Fixes

- **demo:** disable responsive plugin when row grouping is enabled ([3f4ad4e](https://github.com/OysteinAmundsen/toolbox/commit/3f4ad4ea0e8039ee002f66ca871b1d6946d7a03b))
- **grid:** clear cached measurements when exiting responsive mode ([e849b9f](https://github.com/OysteinAmundsen/toolbox/commit/e849b9fe785cdc0b8e2bc073c1b78dd543174410))
- **grid:** prevent infinite loop when responsive + grouping plugins combined ([e677356](https://github.com/OysteinAmundsen/toolbox/commit/e67735658afc0830263eb9c1ce8d98570cf1de19))
- **grid:** properly reset row element state when recycling between plugins ([548ef9c](https://github.com/OysteinAmundsen/toolbox/commit/548ef9c773d95878277fe365634183b36b606e93))

### Performance Improvements

- **grid:** eliminate duplicate afterRender calls during render cycle ([605991d](https://github.com/OysteinAmundsen/toolbox/commit/605991de9f72f4beee2f1a120631d9fbab55141e))
- **grid:** reduce render cycles during initialization and mode switches ([24e8c3c](https://github.com/OysteinAmundsen/toolbox/commit/24e8c3c13c627d1d937e031a3f3811ef1f7fa336))

## [1.1.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.1.0...grid-1.1.1) (2026-01-22)

### Bug Fixes

- **grid:** skip group rows in ResponsivePlugin cardRenderer ([b69e774](https://github.com/OysteinAmundsen/toolbox/commit/b69e774bb31f017e0d6f40ce241f28e86c043b4c))

## [1.1.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-1.0.0...grid-1.1.0) (2026-01-22)

### Features

- **grid:** add plugin manifest system for declarative validation ([#59](https://github.com/OysteinAmundsen/toolbox/issues/59)) ([31874ee](https://github.com/OysteinAmundsen/toolbox/commit/31874eeeea57299af9bce121d9acc6ce0ab9b8bf))
- **grid:** add ResponsivePlugin for card layout mode ([#56](https://github.com/OysteinAmundsen/toolbox/issues/56)) ([#62](https://github.com/OysteinAmundsen/toolbox/issues/62)) ([98d8057](https://github.com/OysteinAmundsen/toolbox/commit/98d8057fffd098ffdc5632603d5f2db03c435a2a))
- **grid:** add triggerOn option to SelectionPlugin ([#53](https://github.com/OysteinAmundsen/toolbox/issues/53)) ([#61](https://github.com/OysteinAmundsen/toolbox/issues/61)) ([733d12f](https://github.com/OysteinAmundsen/toolbox/commit/733d12f36a2ad888125511b188ed057b0599d3de))

## [1.0.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.6.0...grid-1.0.0) (2026-01-21)

### ⚠ BREAKING CHANGES

- **grid:** remove all deprecated APIs for v1.0.0
- **grid:** move editOn from core to EditingPlugin ownership

### Features

- **grid-angular:** support component classes in column config ([9c0bb3b](https://github.com/OysteinAmundsen/toolbox/commit/9c0bb3b7fce871685ef05e702ca09c93d608bdef))
- **grid:** add cell-click and row-click events for consumers ([0e8366f](https://github.com/OysteinAmundsen/toolbox/commit/0e8366f0b603f16032b2a6dfd33b6c26175b7ae9))
- **grid:** add editorParams for built-in editor configuration ([#49](https://github.com/OysteinAmundsen/toolbox/issues/49)) ([ef73c16](https://github.com/OysteinAmundsen/toolbox/commit/ef73c164c8d8522e03abbd1cf65a454b5456d7b5))
- **grid:** add row update api ([#51](https://github.com/OysteinAmundsen/toolbox/issues/51)) ([c75010c](https://github.com/OysteinAmundsen/toolbox/commit/c75010c2128d54e6874a060375d8c1b540db1ac9))
- **grid:** add type-level default renderers and editors ([b13421d](https://github.com/OysteinAmundsen/toolbox/commit/b13421d8abad014d3e3e486545db6c9ff7126d6e))
- **grid:** add unified cell-activate event with trigger discriminator ([723eaf6](https://github.com/OysteinAmundsen/toolbox/commit/723eaf63c00423d1759b083349d131c711ea32b4))
- **grid:** support [@group](https://github.com/group) tags in typedoc-to-mdx script ([1a0512b](https://github.com/OysteinAmundsen/toolbox/commit/1a0512bce36d66429b3c94e3cc350007f36dec8c))

### Miscellaneous

- **grid:** remove all deprecated APIs for v1.0.0 ([16bdefa](https://github.com/OysteinAmundsen/toolbox/commit/16bdefa57d1f3166cb05c678438e4a1027596d83))

### Code Refactoring

- **grid:** move editOn from core to EditingPlugin ownership ([01d5708](https://github.com/OysteinAmundsen/toolbox/commit/01d570854dd0fc2fa2982183ef36515e37bfeb33))

## [0.6.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.5.0...grid-0.6.0) (2026-01-19)

### Features

- **grid:** add cellClass and rowClass callbacks for dynamic styling ([5a5121c](https://github.com/OysteinAmundsen/toolbox/commit/5a5121c3c1cec3666d646c4615d86e17d83c2a57))
- **grid:** add createGrid/queryGrid factory functions ([c00fba0](https://github.com/OysteinAmundsen/toolbox/commit/c00fba0b306f19e73106e59d3ec5a90d4c2fc5b3))

### Bug Fixes

- **grid:** narrow sideEffects to enable tree-shaking ([6e006fe](https://github.com/OysteinAmundsen/toolbox/commit/6e006fe57a335eb0d94e3b1bbcd63a48508d2bcd))
- lint errors ([21af95d](https://github.com/OysteinAmundsen/toolbox/commit/21af95d0716d53d4d261f5852eccd86030a32163))

### Performance Improvements

- **grid:** delegate row click/dblclick events ([923ba46](https://github.com/OysteinAmundsen/toolbox/commit/923ba46b8c4a67843f0bf1b58cb1695e7653c226))

## [0.5.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.4.2...grid-0.5.0) (2026-01-18)

### Features

- **grid:** add vertical resize indicator line on column resize hover ([ce42745](https://github.com/OysteinAmundsen/toolbox/commit/ce4274537958aa099ec19dc24546a79e81b6541f))
- **grid:** extend column group borders through all data rows ([75d8c2c](https://github.com/OysteinAmundsen/toolbox/commit/75d8c2c0d76965e410a1b11131ae8560be193867))
- **grid:** implement CSS Cascade Layers for styling architecture ([b0c5067](https://github.com/OysteinAmundsen/toolbox/commit/b0c50678d5527c042707916821dc89c67f960d76))
- **grid:** refactor CSS variables to use base tokens and relative units ([6ac52f4](https://github.com/OysteinAmundsen/toolbox/commit/6ac52f43bcdc8a7f13fbb7c39e9bd6eb19ddcfa3))
- **grid:** removed shadowDom to allow for easier styling of the grid ([#42](https://github.com/OysteinAmundsen/toolbox/issues/42)) ([da1c6d4](https://github.com/OysteinAmundsen/toolbox/commit/da1c6d46d14fa338878253e1d52913aab381b17e))
- **grid:** use CSS Anchor Positioning for filter panel with JS fallback ([22a51da](https://github.com/OysteinAmundsen/toolbox/commit/22a51da19effac648724828532f2984f42be070c))

### Bug Fixes

- **editing:** fix editing plugin not rendering custom editors properly. ([e67adeb](https://github.com/OysteinAmundsen/toolbox/commit/e67adeb0f34ec1c7bca31490060b0fb47b9a0bee))
- **grid:** accumulate plugin styles across multiple grid instances ([25d093a](https://github.com/OysteinAmundsen/toolbox/commit/25d093ad7a5819613329e42e4eceafe107c42e8b))
- **grid:** align filter panel to header cell instead of filter icon ([7378677](https://github.com/OysteinAmundsen/toolbox/commit/737867750057df11265c43653c9b88537c5a494e))
- **grid:** correct context menu conditional items story to use disabled function ([f7e38bd](https://github.com/OysteinAmundsen/toolbox/commit/f7e38bd7ebcf776f42cd8e086e2f22455fad29ae))
- **grid:** ensure numeric widths are used for column resizing ([5cd4076](https://github.com/OysteinAmundsen/toolbox/commit/5cd4076a82be0a0225aefb84b76d87a306ba6088))
- **grid:** respect caseSensitive in filter panel search ([1048336](https://github.com/OysteinAmundsen/toolbox/commit/104833648b50a130b5ccff14fb0054070351addf))
- **reorder:** column-move event must be emitted before actual move in order to cancel it ([55a4026](https://github.com/OysteinAmundsen/toolbox/commit/55a4026d5ccc83c04a5cddfd5663af00b6abbeb6))
- **visibility:** account for utility columns in reorder index ([d26d1ae](https://github.com/OysteinAmundsen/toolbox/commit/d26d1aebaff923678b9635ec7a6c944f412001c7))

## [0.4.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.4.1...grid-0.4.2) (2026-01-17)

### Bug Fixes

- build errors ([cccfdc5](https://github.com/OysteinAmundsen/toolbox/commit/cccfdc5806d7bed4bac447ccfcbfd63318315582))
- finetuning plugins ([88d1d6a](https://github.com/OysteinAmundsen/toolbox/commit/88d1d6a3e387455f5d150ae3a503a8212f10b3d2))

### Enhancements

- streamlined DX for plugin development ([f69dd4d](https://github.com/OysteinAmundsen/toolbox/commit/f69dd4d48d0fe4f84eddd8e03ee10240cdf35d38))

## [0.4.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.4.0...grid-0.4.1) (2026-01-16)

### Enhancements

- added plugin dependency manifest ([7daecc2](https://github.com/OysteinAmundsen/toolbox/commit/7daecc2f98cebe10d66eced951fa57f44ff6d95d))
- **grid:** Added inter-plugin dependencies ([05f9f8e](https://github.com/OysteinAmundsen/toolbox/commit/05f9f8e2bc39be8ea9b39debfd09771542d21dbc))

## [0.4.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.3.3...grid-0.4.0) (2026-01-16)

### Features

- **grid:** Moved editing capabilities out of core. This is now an opt-in plugin instead. ([4e1ee94](https://github.com/OysteinAmundsen/toolbox/commit/4e1ee94faee560c477993d65424b7e0058bba1a0))
- **grid:** moved to a centralized configuration manager ([06286e7](https://github.com/OysteinAmundsen/toolbox/commit/06286e7d570f64592b3cd400d2e9b828b2de8d95))

### Bug Fixes

- **docs:** Examples for angular. ([2b9fdca](https://github.com/OysteinAmundsen/toolbox/commit/2b9fdcabf50f986e00a01d3dbf874189554e2d09))
- **rendering:** plugins did not render correctly after refactor ([4dd6d12](https://github.com/OysteinAmundsen/toolbox/commit/4dd6d120396a87f767c8bdaeba54a8ddfe65729e))

### Enhancements

- **docs:** improved documentation with the opt-in and good and bad practice. ([605d951](https://github.com/OysteinAmundsen/toolbox/commit/605d9515f973356c3c68eaa4d160ceaa9f3dabe8))
- **grid:** added a centralized rendering pipeline to prevent race conditions in rendering. ([8981998](https://github.com/OysteinAmundsen/toolbox/commit/898199873bd5691b020fe621a596c7fa43ce5707))
- **grid:** added a non-intrusive debug log. ([16dc37a](https://github.com/OysteinAmundsen/toolbox/commit/16dc37a5cf5e8ad5658ff1a6d21f5010ee0e1275))
- **grid:** increased typesafety and documentation ([bd63078](https://github.com/OysteinAmundsen/toolbox/commit/bd630784ecf3043ecb1a37ca2a3498d91ef4a20b))

## [0.3.3](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.3.2...grid-0.3.3) (2026-01-12)

### Bug Fixes

- **docs:** update README files for grid-angular, grid-react, and grid with new features and sponsorship links ([6b12d8a](https://github.com/OysteinAmundsen/toolbox/commit/6b12d8a01e4da19ff602af6ce896170239c44367))
- **shell:** escape HTML in shell header title to prevent XSS vulnerabilities ([6b12d8a](https://github.com/OysteinAmundsen/toolbox/commit/6b12d8a01e4da19ff602af6ce896170239c44367))

## [0.3.2](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.3.1...grid-0.3.2) (2026-01-12)

### Bug Fixes

- resolve lint errors and improve package documentation ([2847835](https://github.com/OysteinAmundsen/toolbox/commit/2847835a3275e5df53a40e1868020d83c7a9406f))

### Enhancements

- **docs:** Improved documentation coverage ([39b5626](https://github.com/OysteinAmundsen/toolbox/commit/39b5626cc2bd16c61b26458d636506797626b7b6))
- **grid-angular:** improved developer ergonomics in creating grids ([2d77f07](https://github.com/OysteinAmundsen/toolbox/commit/2d77f071de68a15d64e5c2b8f80c13a89a13217b))
- **grid:** framework and aria support ([a7266c8](https://github.com/OysteinAmundsen/toolbox/commit/a7266c8137c57b677f6dd2f439dab378a090114f))

## [0.3.1](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.3.0...grid-0.3.1) (2026-01-10)

### Bug Fixes

- lint errors ([e4b93a6](https://github.com/OysteinAmundsen/toolbox/commit/e4b93a69cf800e42cefdf9e398fc7ded7eb49f48))

## [0.3.0](https://github.com/OysteinAmundsen/toolbox/compare/grid-0.2.8...grid-0.3.0) (2026-01-10)

### Features

- added angular support through a separate wrapper package for the grid ([baaa1ee](https://github.com/OysteinAmundsen/toolbox/commit/baaa1ee65cef5531a8af941516d6d812bdd8762e))
- **grid:** unified resizable tool panel with accordion sections ([44e13b7](https://github.com/OysteinAmundsen/toolbox/commit/44e13b79e79c887fca595040469aa7c389a2ae10))

### Bug Fixes

- added storybook url to npm ([0561b97](https://github.com/OysteinAmundsen/toolbox/commit/0561b977f5420a036e791cc46630aca89c9be236))
- **column:** resize broke after refactor. ([9f6ffae](https://github.com/OysteinAmundsen/toolbox/commit/9f6ffae40b42f92c74bcc1f17a1ae8778e8c94d3))
- **docs:** fix logo links and default initial page ([279969f](https://github.com/OysteinAmundsen/toolbox/commit/279969f4234754c3e78d6764785c5ec6be9466de))
- **grid:** add version attribute for debugging ([#12](https://github.com/OysteinAmundsen/toolbox/issues/12)) ([d3a15e8](https://github.com/OysteinAmundsen/toolbox/commit/d3a15e855d15cca3e87570a0dcb61c904d45dd2c))
- **grid:** added animation support ([66e056a](https://github.com/OysteinAmundsen/toolbox/commit/66e056a7929c3d3c449eb7216ade563eff05a42a))
- **grid:** all.ts re-exports full core API + document icons config ([69c7501](https://github.com/OysteinAmundsen/toolbox/commit/69c7501ac67a8cc70c5ac79dbb6f5ee7b38f293b))
- **grid:** ARIA compliance, keyboard nav, editing lifecycle, and virtualization ([7600fec](https://github.com/OysteinAmundsen/toolbox/commit/7600feca1994dd6730d383fbf2bcacee9d183c6a))
- **grid:** bugfixes for plugins so that the controls in the docs work as expected ([cb9ced0](https://github.com/OysteinAmundsen/toolbox/commit/cb9ced086f184f914a6d77371f76e46893d7893a))
- **grid:** editOn should be allowed to disable editing by setting `false` ([31c0ea7](https://github.com/OysteinAmundsen/toolbox/commit/31c0ea73f4ed6337273c03b3d05f179def067db9))
- **grid:** erroneous link ([08d747e](https://github.com/OysteinAmundsen/toolbox/commit/08d747e65f3dbc55b721a44d92afb4abdc53e853))
- **grid:** GridElement interface to include focusRow/focusCol properties ([#2](https://github.com/OysteinAmundsen/toolbox/issues/2)) ([a12a43f](https://github.com/OysteinAmundsen/toolbox/commit/a12a43fac53f687aadfc7c8e819c5d98a38d4b14))
- **grid:** linting error ([ffc68ce](https://github.com/OysteinAmundsen/toolbox/commit/ffc68cea3bdff74ec743198a5ac71a4a9a3149a3))
- **grid:** Potential fix for code scanning alert no. 6: Prototype-polluting assignment ([#9](https://github.com/OysteinAmundsen/toolbox/issues/9)) ([ca361ca](https://github.com/OysteinAmundsen/toolbox/commit/ca361ca93fbeaa74755f610efc2918dae8c28b75))
- **grid:** scroll bug when in datasets with less than 24 rows ([e49206f](https://github.com/OysteinAmundsen/toolbox/commit/e49206ffa986707e52400a7954a9d113bc08c853))
- **grid:** viewRenderer cells not updating on row data change ([e5aefde](https://github.com/OysteinAmundsen/toolbox/commit/e5aefde08e38efc3bff27e951b3edb42d57438f1))
- **keyboard:** Home/End key behavior with pinned columns ([e3e716c](https://github.com/OysteinAmundsen/toolbox/commit/e3e716c9870902b18c71681798770a6580d829a8))
- release please config ([87b25a9](https://github.com/OysteinAmundsen/toolbox/commit/87b25a9a866dc9c13918f19a1817046d6917c6c5))
- scrolling moves selection ([db11353](https://github.com/OysteinAmundsen/toolbox/commit/db11353af52ae3dd65e95505a034c2db68dcf5df))
- selection follows data during scroll, touch scrolling, sticky column drag ([e6aefa1](https://github.com/OysteinAmundsen/toolbox/commit/e6aefa103bf03454add13603f90a5f0f0d9c3702))
- **selection:** keyboard range selection ([aa1842b](https://github.com/OysteinAmundsen/toolbox/commit/aa1842b64485ff39a105469df822a7a2c6ca35b5))
- **selection:** Should not select cells when shift+tab'ing through the cells ([b87324f](https://github.com/OysteinAmundsen/toolbox/commit/b87324f79221a942ddab3250e53adea24b5db1df))
- test ([59c89d1](https://github.com/OysteinAmundsen/toolbox/commit/59c89d16603ffdfb44b00f23f9b8fa22afc6ba4a))

### Enhancements

- **docs:** added a demo page showcasing more complex grid examples ([0d1f147](https://github.com/OysteinAmundsen/toolbox/commit/0d1f147bb40dcf37e62ade6f91a89ba082ba0d51))
- **docs:** Enhanced demo page ([e61b8b8](https://github.com/OysteinAmundsen/toolbox/commit/e61b8b8cce852c52aba6889140a21c82eaf9a707))
- **docs:** Open stories in fullscreen ([b18a847](https://github.com/OysteinAmundsen/toolbox/commit/b18a84759dca6d0e9741f9408d5b43afcfef38c1))
- **grid:** add rowHeight configuration for virtualization and improve cell focus handling ([cdec8bb](https://github.com/OysteinAmundsen/toolbox/commit/cdec8bbf2bc45a0c4a4641e0e87b8cc64c9674ea))
- **grid:** added momentum scroll for touch devices ([9c9b994](https://github.com/OysteinAmundsen/toolbox/commit/9c9b9944ad783a67f79cb13b6ae6d0bd8915ad2e))
- **grid:** Cleaned up public facing api. Properly marked internal members ([6f03459](https://github.com/OysteinAmundsen/toolbox/commit/6f034592c606fcc1f480bec39823df6fbbc7d3b8))
- **grid:** implement async sorting and filtering handlers for server-side operations ([530a9b6](https://github.com/OysteinAmundsen/toolbox/commit/530a9b65090cc9bef53ddd9b78805be3b2b0f5e6))
- **grid:** Implement inter-plugin communication ([876ae8f](https://github.com/OysteinAmundsen/toolbox/commit/876ae8f11d51bc3750f6bc5edac92ec936d9c724))
- **groupingColumns:** Added a new gridConfig property to group columns by. ([e88d44e](https://github.com/OysteinAmundsen/toolbox/commit/e88d44eea25e8f6f2e806e72959bb44b9ca9a393))
- **keyboard:** enhance keyboard navigation with CTRL+Home/End functionality ([2ff50d4](https://github.com/OysteinAmundsen/toolbox/commit/2ff50d45b3a9ce240353b8ad39dd6e2111af0464))

## [0.2.8](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.7...v0.2.8) (2026-01-05)

### Bug Fixes

- **grid:** scroll bug when in datasets with less than 24 rows ([e49206f](https://github.com/OysteinAmundsen/toolbox/commit/e49206ffa986707e52400a7954a9d113bc08c853))

## [0.2.7](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.6...v0.2.7) (2026-01-04)

### Bug Fixes

- **grid:** added animation support ([66e056a](https://github.com/OysteinAmundsen/toolbox/commit/66e056a7929c3d3c449eb7216ade563eff05a42a))

### Enhancements

- **docs:** added svg logo and favicon ([2e25aea](https://github.com/OysteinAmundsen/toolbox/commit/2e25aeaa955ff421c2ce60b926e543b83e6536a1))
- **grid:** implement async sorting and filtering handlers for server-side operations ([530a9b6](https://github.com/OysteinAmundsen/toolbox/commit/530a9b65090cc9bef53ddd9b78805be3b2b0f5e6))

## [0.2.6](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.5...v0.2.6) (2026-01-03)

### Bug Fixes

- **grid:** bugfixes for plugins so that the controls in the docs work as expected ([cb9ced0](https://github.com/OysteinAmundsen/toolbox/commit/cb9ced086f184f914a6d77371f76e46893d7893a))
- **selection:** keyboard range selection ([aa1842b](https://github.com/OysteinAmundsen/toolbox/commit/aa1842b64485ff39a105469df822a7a2c6ca35b5))

### Enhancements

- **grid:** added momentum scroll for touch devices ([9c9b994](https://github.com/OysteinAmundsen/toolbox/commit/9c9b9944ad783a67f79cb13b6ae6d0bd8915ad2e))

## [0.2.5](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.4...v0.2.5) (2026-01-03)

### Bug Fixes

- **column:** resize broke after refactor. ([9f6ffae](https://github.com/OysteinAmundsen/toolbox/commit/9f6ffae40b42f92c74bcc1f17a1ae8778e8c94d3))
- **docs:** fix logo links and default initial page ([279969f](https://github.com/OysteinAmundsen/toolbox/commit/279969f4234754c3e78d6764785c5ec6be9466de))

### Enhancements

- **docs:** light-dark mode toggle ([da9b691](https://github.com/OysteinAmundsen/toolbox/commit/da9b6912176444846c8b863cd5941a76d1a66e97))
- **docs:** Open stories in fullscreen ([b18a847](https://github.com/OysteinAmundsen/toolbox/commit/b18a84759dca6d0e9741f9408d5b43afcfef38c1))

## [0.2.4](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.3...v0.2.4) (2026-01-02)

### Enhancements

- **grid:** Cleaned up public facing api. Properly marked internal members ([6f03459](https://github.com/OysteinAmundsen/toolbox/commit/6f034592c606fcc1f480bec39823df6fbbc7d3b8))

## [0.2.3](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.2...v0.2.3) (2026-01-01)

### Bug Fixes

- **keyboard:** Home/End key behavior with pinned columns ([e3e716c](https://github.com/OysteinAmundsen/toolbox/commit/e3e716c9870902b18c71681798770a6580d829a8))
- test ([59c89d1](https://github.com/OysteinAmundsen/toolbox/commit/59c89d16603ffdfb44b00f23f9b8fa22afc6ba4a))

### Enhancements

- **grid:** add rowHeight configuration for virtualization and improve cell focus handling ([cdec8bb](https://github.com/OysteinAmundsen/toolbox/commit/cdec8bbf2bc45a0c4a4641e0e87b8cc64c9674ea))
- **grid:** Implement inter-plugin communication ([876ae8f](https://github.com/OysteinAmundsen/toolbox/commit/876ae8f11d51bc3750f6bc5edac92ec936d9c724))
- **keyboard:** enhance keyboard navigation with CTRL+Home/End functionality ([2ff50d4](https://github.com/OysteinAmundsen/toolbox/commit/2ff50d45b3a9ce240353b8ad39dd6e2111af0464))

## [0.2.2](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.1...v0.2.2) (2025-12-31)

### Bug Fixes

- **grid:** add version attribute for debugging ([#12](https://github.com/OysteinAmundsen/toolbox/issues/12)) ([d3a15e8](https://github.com/OysteinAmundsen/toolbox/commit/d3a15e855d15cca3e87570a0dcb61c904d45dd2c))
- **grid:** Potential fix for code scanning alert no. 6: Prototype-polluting assignment ([#9](https://github.com/OysteinAmundsen/toolbox/issues/9)) ([ca361ca](https://github.com/OysteinAmundsen/toolbox/commit/ca361ca93fbeaa74755f610efc2918dae8c28b75))

## [0.2.1](https://github.com/OysteinAmundsen/toolbox/compare/v0.2.0...v0.2.1) (2025-12-31)

### Bug Fixes

- **ci:** move npm publish to release-please, run tests on PRs only ([bc9a6b9](https://github.com/OysteinAmundsen/toolbox/commit/bc9a6b9662cadda72e5f0b5d60ae089fff942990))
- **ci:** run tests on release-please branch for status checks ([#6](https://github.com/OysteinAmundsen/toolbox/issues/6)) ([c93372c](https://github.com/OysteinAmundsen/toolbox/commit/c93372c9bd69eb4bad675acde0297634a5450359))

## [0.2.0](https://github.com/OysteinAmundsen/toolbox/compare/v0.1.2...v0.2.0) (2025-12-31)

### Features

- **grid:** unified resizable tool panel with accordion sections ([44e13b7](https://github.com/OysteinAmundsen/toolbox/commit/44e13b79e79c887fca595040469aa7c389a2ae10))

### Bug Fixes

- added storybook url to npm ([0561b97](https://github.com/OysteinAmundsen/toolbox/commit/0561b977f5420a036e791cc46630aca89c9be236))
- **grid:** all.ts re-exports full core API + document icons config ([69c7501](https://github.com/OysteinAmundsen/toolbox/commit/69c7501ac67a8cc70c5ac79dbb6f5ee7b38f293b))
- **grid:** ARIA compliance, keyboard nav, editing lifecycle, and virtualization ([7600fec](https://github.com/OysteinAmundsen/toolbox/commit/7600feca1994dd6730d383fbf2bcacee9d183c6a))
- **grid:** erroneous link ([08d747e](https://github.com/OysteinAmundsen/toolbox/commit/08d747e65f3dbc55b721a44d92afb4abdc53e853))
- **grid:** GridElement interface to include focusRow/focusCol properties ([#2](https://github.com/OysteinAmundsen/toolbox/issues/2)) ([a12a43f](https://github.com/OysteinAmundsen/toolbox/commit/a12a43fac53f687aadfc7c8e819c5d98a38d4b14))
- **grid:** linting error ([ffc68ce](https://github.com/OysteinAmundsen/toolbox/commit/ffc68cea3bdff74ec743198a5ac71a4a9a3149a3))
- **grid:** viewRenderer cells not updating on row data change ([e5aefde](https://github.com/OysteinAmundsen/toolbox/commit/e5aefde08e38efc3bff27e951b3edb42d57438f1))
- scrolling moves selection ([db11353](https://github.com/OysteinAmundsen/toolbox/commit/db11353af52ae3dd65e95505a034c2db68dcf5df))
- selection follows data during scroll, touch scrolling, sticky column drag ([e6aefa1](https://github.com/OysteinAmundsen/toolbox/commit/e6aefa103bf03454add13603f90a5f0f0d9c3702))
- storybook preview works on github pages ([cc9efed](https://github.com/OysteinAmundsen/toolbox/commit/cc9efed12c59a418614200514caa88149fe91629))

## 0.1.1 (2025-12-30)

### Bug Fixes

- **grid:** ARIA compliance, keyboard nav, editing lifecycle, and virtualization ([7600fec](https://github.com/OysteinAmundsen/toolbox/commit/7600feca1994dd6730d383fbf2bcacee9d183c6a))
- **grid:** erroneous link ([08d747e](https://github.com/OysteinAmundsen/toolbox/commit/08d747e65f3dbc55b721a44d92afb4abdc53e853))
- **grid:** linting error ([ffc68ce](https://github.com/OysteinAmundsen/toolbox/commit/ffc68cea3bdff74ec743198a5ac71a4a9a3149a3))

## 0.1.0 (2025-12-30)

### Features

- **grid:** unified resizable tool panel with accordion sections ([44e13b7](https://github.com/OysteinAmundsen/toolbox/commit/44e13b79e79c887fca595040469aa7c389a2ae10))

## 0.0.7 (2025-12-29)

### Bug Fixes

- added storybook url to npm ([0561b97](https://github.com/OysteinAmundsen/toolbox/commit/0561b977f5420a036e791cc46630aca89c9be236))
- **grid:** all.ts re-exports full core API + document icons config ([69c7501](https://github.com/OysteinAmundsen/toolbox/commit/69c7501ac67a8cc70c5ac79dbb6f5ee7b38f293b))
- **grid:** viewRenderer cells not updating on row data change ([e5aefde](https://github.com/OysteinAmundsen/toolbox/commit/e5aefde08e38efc3bff27e951b3edb42d57438f1))
- scrolling moves selection ([db11353](https://github.com/OysteinAmundsen/toolbox/commit/db11353af52ae3dd65e95505a034c2db68dcf5df))
- selection follows data during scroll, touch scrolling, sticky column drag ([e6aefa1](https://github.com/OysteinAmundsen/toolbox/commit/e6aefa103bf03454add13603f90a5f0f0d9c3702))
- storybook preview works on github pages ([cc9efed](https://github.com/OysteinAmundsen/toolbox/commit/cc9efed12c59a418614200514caa88149fe91629))
