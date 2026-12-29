# Changelog

## [3.0.1](https://github.com/yohi/nexus/compare/v3.0.0...v3.0.1) (2026-12-29)


### Bug Fixes

* [#391](https://github.com/yohi/nexus/issues/391) storage writer lease proofの一時的な欠落を抑制 ([f923248](https://github.com/yohi/nexus/commit/f9232489a7485a1b53891d421a430d4806e643d1))
* **deps:** resolve production dependency security advisories ([2f5ab6d](https://github.com/yohi/nexus/commit/2f5ab6dd84c9821efaea672c9670ea4109aff5e6))
* **deps:** resolve production dependency security advisories ([7378d7a](https://github.com/yohi/nexus/commit/7378d7a456d8b1b7448421924e25b8fede8a4663)), closes [#403](https://github.com/yohi/nexus/issues/403)
* storage writer lease proofの一時的な欠落を抑制 ([ef0d955](https://github.com/yohi/nexus/commit/ef0d9552401db0bac10f511640b8731828ab1a9c))
* **test:** HTTP v2 serve E2Eのcoordination rootを分離 ([79b2b83](https://github.com/yohi/nexus/commit/79b2b835264f8d2074e431afab4b57bb44c5f9ce))
* **test:** isolate coordination root in HTTP v2 serve E2E ([b61c19f](https://github.com/yohi/nexus/commit/b61c19fbc5777a17e9f2618c71fc83e57df3401d))

## [3.0.0](https://github.com/yohi/nexus/compare/v2.12.0...v3.0.0) (2026-12-10)


### Features

* **remote:** serve-remoteコマンドとHTTPリスナーを追加（Remote MCP 2/3） ([9132bc5](https://github.com/yohi/nexus/commit/9132bc5455606277244c1ad99b55e990a4c1eb94))
* **remote:** serve-remoteコマンドとランタイム統合を追加 ([21efc5a](https://github.com/yohi/nexus/commit/21efc5a2e79a749e8aefa02d407409f689e7b2a2))
* **remote:** serve-remoteコマンドとランタイム統合を追加 ([fea9a34](https://github.com/yohi/nexus/commit/fea9a342ae9917eea460159c7b8cd5b1742be914))
* **remote:** トークンファイル検証と静的トークン認証を追加 ([59ee4d7](https://github.com/yohi/nexus/commit/59ee4d7ff562f60a48fd097192ca22dc6fa2216a)), closes [#389](https://github.com/yohi/nexus/issues/389)
* **remote:** リモート専用Streamable HTTPリスナーを追加 ([cb4a8e9](https://github.com/yohi/nexus/commit/cb4a8e9b5c46109b6814c0f8332150ad4655096a))
* **remote:** リモート専用Streamable HTTPリスナーを追加 ([6950e6d](https://github.com/yohi/nexus/commit/6950e6dd9395896aceb673bddf0dba32e6714aa0))
* **remote:** リモート設定・トークン認証・承認コミット境界を追加（Remote MCP 1/3） ([72fc00a](https://github.com/yohi/nexus/commit/72fc00a3d3bfb124d7aae1389a5cf45419510e8b))
* **remote:** リモート設定の読み込みと検証を追加 ([dbf6368](https://github.com/yohi/nexus/commit/dbf63685b3c9fca3be19fe73c0e550f06c44aa7f)), closes [#389](https://github.com/yohi/nexus/issues/389)
* **remote:** 承認コミット境界とファイル適格性検証を追加 ([ec55d4c](https://github.com/yohi/nexus/commit/ec55d4c551ab70158b22474a555f2ebb16d5b1a0))
* **remote:** 統合テスト・連携契約と残存リスク修正を追加（Remote MCP 3/3） ([45e0753](https://github.com/yohi/nexus/commit/45e0753571da5d4d8104ea3a979688633dd67905))
* **remote:** 読み取り専用ツール許可リストと応答出自検証を追加 ([be0488e](https://github.com/yohi/nexus/commit/be0488e2f60604778a76a3263ab878d0e56b4464))


### Bug Fixes

* **remote:** BOM付きソースのreadiness照合を修正 ([7eb65a2](https://github.com/yohi/nexus/commit/7eb65a24d6f7d80b4e9c62468986824fdc0fff99))
* **remote:** ready後の定期ソーススイープとLANCEDB_LOG必須チェックを追加 ([aa1b98b](https://github.com/yohi/nexus/commit/aa1b98b21c40a56a6edd4420fbe887cfc053b864)), closes [#389](https://github.com/yohi/nexus/issues/389)
* **remote:** storage領域と初回準備を分離 ([d35805c](https://github.com/yohi/nexus/commit/d35805c143835b53162687a1bee074d8eefac075))
* **remote:** ソース検証のSHA-1依存とgit実行経路を是正 ([e405996](https://github.com/yohi/nexus/commit/e4059960668f0af46ecb4fb0eb52f2715705b86c)), closes [#389](https://github.com/yohi/nexus/issues/389)
* **remote:** 切断時の応答slotを解放 ([8323efc](https://github.com/yohi/nexus/commit/8323efc4f5eb21fd6d800b896ebd2bf9bb8718e3))
* **remote:** 検索件数の省略時に設定上限を適用 ([2a0a054](https://github.com/yohi/nexus/commit/2a0a054da66e2df4c1e7a75eb32cb5a072087270))
* **remote:** 設定パスの包含判定を厳密化 ([1df53ce](https://github.com/yohi/nexus/commit/1df53ce422c24a1675ee22c2bffe9191993294aa))
* リモート検証とスロット保持を厳密化 ([8c0631f](https://github.com/yohi/nexus/commit/8c0631fe38843647ae7f568fea6565c8f1705c3d))


### Miscellaneous Chores

* prepare Nexus v3.0.0 hybrid MCP release ([136f2ec](https://github.com/yohi/nexus/commit/136f2ece1e5e6d810cbc11a0a02dad2d51937bfe)), closes [#389](https://github.com/yohi/nexus/issues/389)

## [2.12.0](https://github.com/yohi/nexus/compare/v2.11.1...v2.12.0) (2026-12-09)


### Features

* **config:** 共有Embedding Cacheのopt-in設定を追加 ([37c34b0](https://github.com/yohi/nexus/commit/37c34b03d4e0cfcbf4754a6c31e9d6ecd83d20c9)), closes [#300](https://github.com/yohi/nexus/issues/300)
* **indexer:** 共有Embedding Tierをpipelineへ統合 ([6d7856d](https://github.com/yohi/nexus/commit/6d7856d0dcd80e2a75bb8e07ad19a88cb05773a9)), closes [#300](https://github.com/yohi/nexus/issues/300)
* **server:** 共有Embedding Cacheをruntimeへ接続 ([bf3b27a](https://github.com/yohi/nexus/commit/bf3b27af462c95556e7a4af1943799d01d1b6850)), closes [#300](https://github.com/yohi/nexus/issues/300)
* **storage:** 共有Cache Tierの縮退制御とMetricsを追加 ([06e112e](https://github.com/yohi/nexus/commit/06e112eb01e27b2eeb31a0c526d1ca5e656ae6f0)), closes [#300](https://github.com/yohi/nexus/issues/300)
* **storage:** 共有CacheのGit Repository Scope解決を追加 ([cd1d596](https://github.com/yohi/nexus/commit/cd1d596335f3e324152af4cc1211be9d638882d0)), closes [#300](https://github.com/yohi/nexus/issues/300)
* **storage:** 共有Cache配置の権限・重複検証を追加 ([b53b4f2](https://github.com/yohi/nexus/commit/b53b4f2923acd01e9137d202d9570eafd64ddb23)), closes [#300](https://github.com/yohi/nexus/issues/300)
* **storage:** 共有Embedding StoreとFloat32 Codecを追加 ([dd2e5ca](https://github.com/yohi/nexus/commit/dd2e5ca014cbad0c6711ab8a295966b1cc5e15a3)), closes [#300](https://github.com/yohi/nexus/issues/300)
* worktree間で共有するopt-inのImmutable Embedding Cacheを追加 ([a5481d9](https://github.com/yohi/nexus/commit/a5481d9ce3b7da81d315303627ace9dd5d88d688))


### Bug Fixes

* **config:** 共有Cache既定値を公開export集合から分離 ([4ddcab6](https://github.com/yohi/nexus/commit/4ddcab69bf1cc810dc50581b397ae837dd58642b)), closes [#300](https://github.com/yohi/nexus/issues/300)
* 共有Embedding Cacheのレビュー指摘を是正 ([801df37](https://github.com/yohi/nexus/commit/801df374e024e4b555d3482ba4d51bc773afd3f7)), closes [#300](https://github.com/yohi/nexus/issues/300)
* 共有Embedding Cacheの永続化順序とDB同一性検証を是正 ([cde9a75](https://github.com/yohi/nexus/commit/cde9a75503f0e15fae3d4c49181ff28faedcb5e7)), closes [#300](https://github.com/yohi/nexus/issues/300)

## [2.11.1](https://github.com/yohi/nexus/compare/v2.11.0...v2.11.1) (2026-12-02)


### Bug Fixes

* Cache Accountingの互換キーとwork単位の整合性を検証 ([dda4c7a](https://github.com/yohi/nexus/commit/dda4c7a1891733b1bfa5e9a245d5dd061bb33865))
* Cache Accountingの互換キー単位の整合性検証を強化 ([9564259](https://github.com/yohi/nexus/commit/95642593b92d06c01702e1e6fbf5fd4c4ae9647d))
* **deps:** 本番依存の脆弱性を修正 ([9a3b88f](https://github.com/yohi/nexus/commit/9a3b88f4bea5b8cc4950519fb4478dd49e0434a7))
* キャッシュmiss時の入力欠落を検出 ([e378f72](https://github.com/yohi/nexus/commit/e378f72f93c7fe394ee602cfa15dd15dbabea473))


### Performance Improvements

* **indexer:** 埋め込み入力を同一ウィンドウ内で重複排除 ([ee7e329](https://github.com/yohi/nexus/commit/ee7e3298825d3320d248b46fb230316e334473e4))
* **indexer:** 埋め込み入力を同一ウィンドウ内で重複排除 ([cdbdf01](https://github.com/yohi/nexus/commit/cdbdf0122548515526df5b89eca9a69488fd0dbe)), closes [#299](https://github.com/yohi/nexus/issues/299)

## [2.11.0](https://github.com/yohi/nexus/compare/v2.10.1...v2.11.0) (2026-11-30)


### Features

* 信頼宣言付きEmbedding Autotune CLIを追加 ([76c9d92](https://github.com/yohi/nexus/commit/76c9d92138ea0afbd90f62034df14bbd568d64c3))
* 信頼宣言付き埋め込み自動調整CLIを追加 ([5a956d6](https://github.com/yohi/nexus/commit/5a956d6f7f707d1d2607ee523a741376133dad88))


### Bug Fixes

* Autotuneの設定解決と測定安全性を是正 ([593e948](https://github.com/yohi/nexus/commit/593e94808adf0b9ac6ca3cdd7a4faf030bbea4ac))
* autotuneレビュー指摘を修正 ([eeae1be](https://github.com/yohi/nexus/commit/eeae1be4a9e6b26590ec924bd898fdcb7eb3a112))
* autotune効果をバッチ測定から算出 ([460b21d](https://github.com/yohi/nexus/commit/460b21d74bdce93b38502a7e28f4d5f3b909c51a))
* **ci:** Bitbucketデプロイ依存の実行を制限 ([2f687b1](https://github.com/yohi/nexus/commit/2f687b133e8d50dd9182b568a31f409f4bcca2bc))
* **ci:** Bitbucketデプロイ依存の実行を制限 ([33a45d4](https://github.com/yohi/nexus/commit/33a45d48bdcb2b99dc6b9f3c97e77b3315cc75c3))
* LSPロック競合テストを安定化 ([acf84c8](https://github.com/yohi/nexus/commit/acf84c83df8d1e561d96ba3f79fb3d6718d02cc8))
* LSPロック競合テストを安定化 ([883665e](https://github.com/yohi/nexus/commit/883665e5f0e76c3b070abc4677d4ef444be7e0df))
* コールドスタート後のCPU実行判定を修正 ([522b591](https://github.com/yohi/nexus/commit/522b59138f5cc2b20521ca0c6359ea5e2943175d))
* バッチ調整失敗時の結果を整合 ([9409a7d](https://github.com/yohi/nexus/commit/9409a7d4b85444cbce3bb94ce88d702a7af7589d))
* 並列ベンチマークで根本エラーを保持 ([53adf84](https://github.com/yohi/nexus/commit/53adf8471060f0cb69ae3794150e77781cae5e3e))

## [2.10.1](https://github.com/yohi/nexus/compare/v2.10.0...v2.10.1) (2026-11-28)


### Bug Fixes

* abort後のobserver publicationを除外 ([1a7604c](https://github.com/yohi/nexus/commit/1a7604ce20fffabbfe47e0d8bad222596f57ae7f))
* get_contextの実バイト範囲を検証 ([3715f40](https://github.com/yohi/nexus/commit/3715f40a21980abf8406b6b67ada4b7eddc4f6eb))
* outline取得後のREAD前に予算を確認 ([85f38b4](https://github.com/yohi/nexus/commit/85f38b415506938d1d030a259d910a6874f1e61a))
* Q06再作成ソースのルートカバレッジを修正 ([e2bcc88](https://github.com/yohi/nexus/commit/e2bcc8884dee1d9dcdc957f638a2c82f00f338f3))
* Q08で古い構造化ソースの返却を防止 ([f130694](https://github.com/yohi/nexus/commit/f13069434f4c3ddbd37f5119dc71923201a19f53))
* Q08ルートプローブでリクエスト中の競合を検証 ([ca53cea](https://github.com/yohi/nexus/commit/ca53cea72198f9d2e1057ba0680590ea5f9ca56c))
* quality adapterの実行証跡を正しく公開 ([f2e9a23](https://github.com/yohi/nexus/commit/f2e9a238c4c4b01f99a001d4cd7fa755126957cf))
* quality benchmarkのSonarCloud指摘を修正 ([1512dd3](https://github.com/yohi/nexus/commit/1512dd3df15fca1914124421dd5d77dd66f3a13b))
* quality検証で切り詰めとGit worktreeを考慮 ([d9c33c1](https://github.com/yohi/nexus/commit/d9c33c1447b478ea0a87a4d3794c1f053963c91c))
* restore immutable Issue 320 benchmark evidence ([105d552](https://github.com/yohi/nexus/commit/105d55297cc6f3d64618e860aea2d121ae1838a9))
* ripgrep実行中の中断を正しく分類 ([387c23c](https://github.com/yohi/nexus/commit/387c23c9ff404dfa2044d3ffab1fa1a776206f3a))
* Rアームのソース採用を完了可能にする ([bf12a39](https://github.com/yohi/nexus/commit/bf12a39947e24b3f3461c35d3558b7ba5f054f8a))
* Rアームの深い位置読み取りを修正 ([9b01ba0](https://github.com/yohi/nexus/commit/9b01ba01409510dbc5d5e8826999ecdd15a7d2f9))
* UTF-8境界での部分読み取りを未検証扱いにする ([f5e86ca](https://github.com/yohi/nexus/commit/f5e86ca056362004d5e5fd117ba61774b4c582ff))
* UTF-8範囲整列を読み取り窓内に制限 ([f41433d](https://github.com/yohi/nexus/commit/f41433de7d63e55edb9b126b119ce08cdf93195b))
* フォールバック検索順序を環境非依存にする ([6fa5645](https://github.com/yohi/nexus/commit/6fa5645aa98c6d82327c1cacf92bbecbf88d1fe9))
* 位置ヒントの検証と予算チェックを整理 ([0de70cb](https://github.com/yohi/nexus/commit/0de70cb471f66193512c10a07e9b97fada5f05ee))
* 共通のJSON正規化を品質レポートで利用 ([f59dbeb](https://github.com/yohi/nexus/commit/f59dbeb908ee00554c8d02d9bdd1353ccd2fe285))
* 品質アダプターのレビュー指摘を修正 ([46efcbe](https://github.com/yohi/nexus/commit/46efcbedf0df0694f52738cc038883c90c640770))
* 品質オラクルの鮮度判定を修正 ([bbf4cb1](https://github.com/yohi/nexus/commit/bbf4cb1bb108fe4ef4a3b88199c0aed013bd45c0))
* 品質スイートのレポートスキーマ期待値を更新 ([8da8eae](https://github.com/yohi/nexus/commit/8da8eae9a25aa971b6bfa2a9ca07af9c1ce5c256))
* 品質ペア実行のfixtureを分離 ([6fc54cb](https://github.com/yohi/nexus/commit/6fc54cbcc58976288b8820874d53fdb7bd28a1d4))
* 品質ベンチマークのcoverage判定を修正 ([3c8bc45](https://github.com/yohi/nexus/commit/3c8bc4514c2914cbd19546446cb6334ca52afe6c))
* 品質ベンチマークのglob判定を修正 ([a3a8518](https://github.com/yohi/nexus/commit/a3a851854a32a5bf97e78acc38897266d2d32e44))
* 品質ベンチマークのprobe証拠を修正 ([8f81419](https://github.com/yohi/nexus/commit/8f8141996c65016bec743693266d731573cce4db))
* 品質ベンチマークのProbe証拠を正確化 ([5bb9c02](https://github.com/yohi/nexus/commit/5bb9c02890a5a47e66f1d178214945cfe749e8f6))
* 品質ベンチマークのSource採用前検証を強化 ([dd0cdd4](https://github.com/yohi/nexus/commit/dd0cdd4279f7397d743cc3da9f65cc7a9a0896e2))
* 品質ベンチマークのソース検証を強化 ([8723eb4](https://github.com/yohi/nexus/commit/8723eb452c86a24ba1969c3653e27e9e25c41a5a))
* 品質ベンチマークのレビュー指摘を修正 ([deeb9ed](https://github.com/yohi/nexus/commit/deeb9edc765ea60134f79882e7493e4a8c483d89))
* 品質ベンチマークのレビュー指摘を修正 ([a98a777](https://github.com/yohi/nexus/commit/a98a7777e4e47eccc628f022720f2ebea7aa215f))
* 品質ベンチマークのレポートとfixtureを修正 ([bc0699a](https://github.com/yohi/nexus/commit/bc0699ac0cfa7fabf4fce408e0741c1611be0387))
* 品質ベンチマークの判定漏れを修正 ([7810a98](https://github.com/yohi/nexus/commit/7810a98739cdfc1ad4ac6d31c98f99fdd0de04f8))
* 品質ベンチマークの回帰テストとSonar指摘を是正 ([2a2516b](https://github.com/yohi/nexus/commit/2a2516b97bae95d4c5fa9c0c50a5ae1e93218a88))
* 品質ベンチマークの採点根拠を修正 ([b27ae7d](https://github.com/yohi/nexus/commit/b27ae7da73c25837a355428543c70ed83ab94eda))
* 品質ベンチマークの読み取りと証跡を安定化 ([a135d86](https://github.com/yohi/nexus/commit/a135d86798db4a679f19cacc483aec4a25750952))
* 品質ベンチマークの読取と採用検証を強化 ([951b5ab](https://github.com/yohi/nexus/commit/951b5ab05e4112c7decb85510299d7086625ba1f))
* 品質ベンチマークレポートの集計を修正 ([c0628ab](https://github.com/yohi/nexus/commit/c0628abb50f43dbc6b5ea7dd809bae4d91f0ca40))
* 品質ポリシーのJSON正規化を修正 ([74c2f3e](https://github.com/yohi/nexus/commit/74c2f3efcb03ec29bf9f90cbb43e6e546f1ca4b3))
* 品質ポリシーのフォールバック経路を修正 ([843313f](https://github.com/yohi/nexus/commit/843313f4d764472737c2f77791b9caa0ba95a80b))
* 品質ポリシーの再試行と例外処理を修正 ([dec90e9](https://github.com/yohi/nexus/commit/dec90e9818ac4347413e791c07c25725af9f3af9))
* 品質ポリシーの採用判定と計測を修正 ([9714acf](https://github.com/yohi/nexus/commit/9714acf4e62fb15375fedc491df3aa20342019ed))
* 品質ポリシーの検証と中断処理を修正 ([8f1c4ce](https://github.com/yohi/nexus/commit/8f1c4cee4be6827c6fffc167d191ba44e74e1fa4))
* 品質探索のcontext予算超過を防止 ([6865f8b](https://github.com/yohi/nexus/commit/6865f8bfeaf0212e3dd2ff27fea5c425820bce6f))
* 拒否応答のソース露出量を正確に集計 ([3aa7535](https://github.com/yohi/nexus/commit/3aa7535765badf3eed0125ba08e228329e07f51a))
* 拒否採点と品質証拠を厳密化 ([ddd8fe7](https://github.com/yohi/nexus/commit/ddd8fe78e6aad96feac5e28330061822e0ae284a))

## [2.10.0](https://github.com/yohi/nexus/compare/v2.9.0...v2.10.0) (2026-11-14)


### Features

* implement same-generation verified no-op and safe rebuild handoff ([1fdb222](https://github.com/yohi/nexus/commit/1fdb2229867d93c1af798deeaa8ce0a07ba996ce))
* Nexus [#360](https://github.com/yohi/nexus/issues/360)方式BのPreflightと復旧を実装 ([2d37221](https://github.com/yohi/nexus/commit/2d3722186161f209f0fb6a77d1f789c623797d0b))


### Bug Fixes

* integrity recovery edge casesを修正 ([549cb5f](https://github.com/yohi/nexus/commit/549cb5f44b5e3ba00dfbd8bc612680e22f691534))
* integrity復旧とイベント再試行を堅牢化 ([b761927](https://github.com/yohi/nexus/commit/b7619271ad9060700ca789bbead510ab5a467de5))
* integrity復旧時のキューとリース検証を強化 ([68735df](https://github.com/yohi/nexus/commit/68735df730f39372785540832d5d28a92f4fc7e2))
* integrity監査と再構築時の安全性を強化 ([176db3e](https://github.com/yohi/nexus/commit/176db3ee1965f702e0f6ac3ccdd31e3abbf0f847))
* loose null比較を厳密比較に変更 ([79f00f6](https://github.com/yohi/nexus/commit/79f00f66cce8a7076c3bb1a629d439fedc44a3c9))
* Merkle祖先ハッシュとno-op検証を修正 ([6ec41ad](https://github.com/yohi/nexus/commit/6ec41ad481be1891bfe9ea3b69f6b068d39a4eb0))
* PR [#363](https://github.com/yohi/nexus/issues/363) Recovery指摘に対応 ([0b3c70a](https://github.com/yohi/nexus/commit/0b3c70a1e59691dceaa8bf9949318e5787b5c527))
* PreflightのlintとSonar指摘を修正 ([4ba4d95](https://github.com/yohi/nexus/commit/4ba4d951cb40839009da59b336dde66db274c5b5))
* Recovery cleanup失敗時の証跡を維持 ([50b5bc7](https://github.com/yohi/nexus/commit/50b5bc7fcbf2e505d05acfbef192f98db690306e))
* Recovery中の復旧証跡を保持 ([f7c2851](https://github.com/yohi/nexus/commit/f7c2851ffd6685e81e715ca59b0bbe13a1f3ae4d))
* Recovery中の復旧証跡を保持 ([40ccd95](https://github.com/yohi/nexus/commit/40ccd951e96eee126b94c43a03f0926a130adb83))
* Structured Catalogの利用可否を確認 ([3925a80](https://github.com/yohi/nexus/commit/3925a80e22db489ec9e826e84c5ad44647886bfd))
* **structured:** preserve vectors on same-generation activation (C, refs [#360](https://github.com/yohi/nexus/issues/360)) ([223376c](https://github.com/yohi/nexus/commit/223376cb2100ba2b4f1bd91788309a00d50e8c39))
* **structured:** preserve vectors on same-generation activation (refs [#360](https://github.com/yohi/nexus/issues/360)) ([00f3c29](https://github.com/yohi/nexus/commit/00f3c29eefec07f4d72e26bf7b7047b10c994061))
* オーバーフロー時の完全スキャンを再試行 ([082c2a0](https://github.com/yohi/nexus/commit/082c2a0599b868f88e66ec2e9ca29047fc885c8b))
* ロールバック時のリースと再スキャンを検証 ([0d0f9e4](https://github.com/yohi/nexus/commit/0d0f9e4a349062ec2897b1c9621d3bd1bbd5e358))
* 再スキャン要求をキューに保持 ([5311587](https://github.com/yohi/nexus/commit/5311587ebcf3d237c0e4094ed135bd4e24075135))
* 手動reindexでembeddingモデル変更を許可 ([9e92dbc](https://github.com/yohi/nexus/commit/9e92dbc07400cf62ea641f8ef7dfc90d433b1534))

## [2.9.0](https://github.com/yohi/nexus/compare/v2.8.0...v2.9.0) (2026-11-12)


### Features

* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) bounded multi-resource writer admission with kernel leases ([9fd75f7](https://github.com/yohi/nexus/commit/9fd75f7ea7835a7180c2e82caf50efaa5d928751))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) gate CLI and every runtime construction path behind writer admission ([fae9056](https://github.com/yohi/nexus/commit/fae9056e66f24190c69d20aa22495b17857f01e3))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) make HTTP Bridge a read-only discovery client with an external startup gate ([d04def3](https://github.com/yohi/nexus/commit/d04def37fdd48ae98d82e5ad922ce24fc5a6e0b7))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) resolve storage ownership targets and inspect read-only ([8eab757](https://github.com/yohi/nexus/commit/8eab75798ccd5b3a40da1aa2f3525af1c53346a4))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) worktree isolation and storage ownership admission (draft) ([722d2de](https://github.com/yohi/nexus/commit/722d2de69b96e4495f2c4bc47433223a5020ddf6))
* 外部StorageのW06同一パス再作成をWorktree Witnessで防止 ([2bb1641](https://github.com/yohi/nexus/commit/2bb1641cb895990b58fca9b0822bce19fd572c02))


### Bug Fixes

* Bridge 起動中の所有権判定競合を回避 ([557640d](https://github.com/yohi/nexus/commit/557640dec618c743e3ccc34a4b881c5d730f7eec))
* coordination root の停止後再作成から復旧 ([c4133a4](https://github.com/yohi/nexus/commit/c4133a4b6fbc9d3e89e1ac67622cdfe7afa383e4))
* coordination root置換後のlease分岐を防止 ([38fd331](https://github.com/yohi/nexus/commit/38fd331ab2f3b1bffcdd0370119eaaa98663e477))
* coordination祖先の信頼性と終了時レースを検証 ([017ebd4](https://github.com/yohi/nexus/commit/017ebd47a23475fbd56508be4a95d9d38747b106))
* coordination親の置換後のlease分岐を防止 ([404aef2](https://github.com/yohi/nexus/commit/404aef24b59dce062e3dcd8562720a9365fd2aae))
* disposable worktree cleanupを強制実行 ([f7eb884](https://github.com/yohi/nexus/commit/f7eb8841d45220d1cfcb926d31dc0a29aeb72d62))
* E2Eのcoordination領域と初回待機を修正 ([a3d04c5](https://github.com/yohi/nexus/commit/a3d04c58959261c00c6b3d06eb60f40cc952f942))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) fail fast on writer lease loss and pin managed shutdown order ([a47718d](https://github.com/yohi/nexus/commit/a47718d2164b875eeec626e30ddb1f6f8f865faf))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) re-read /proc/locks before reporting a held lease as absent ([1af1727](https://github.com/yohi/nexus/commit/1af1727c2607384507b992a0cb19f3e03553f5ee))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) refuse admission overlapping a live writer's nested targets ([2050257](https://github.com/yohi/nexus/commit/20502574f1f56878c3ae5c2a91b1246a9af4ff5d))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) treat claim-publication temp files as explained entries ([b0427cc](https://github.com/yohi/nexus/commit/b0427cc1896e89bb0da42cc1972edc0759f3ee7d))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) validate --port and --idle-shutdown-ms before writer admission ([e7f4d52](https://github.com/yohi/nexus/commit/e7f4d52805d154f92494dc878a69d1de799bd559))
* **nexus:** [#297](https://github.com/yohi/nexus/issues/297) write Bridge startup logs through a single no-create fd and detach after publish ([1d91220](https://github.com/yohi/nexus/commit/1d912201884e56ea1b3c662611d12b177d568d0c))
* SQLite sidecarの所有権衝突を拒否 ([e7e8ab5](https://github.com/yohi/nexus/commit/e7e8ab5aa525dc6a33737775470102fb68055ae2))
* W06で初回index処理の終了を待機 ([10e93e3](https://github.com/yohi/nexus/commit/10e93e31ede5e481ea28e3cb43b163f3853dddae))
* Witness検証と早期拒否を強化 ([ed04d44](https://github.com/yohi/nexus/commit/ed04d44e548af2fa82ef607f7bcddec8e09694a1))
* WriterAdmission検証とW06初期化競合を修正 ([fa66603](https://github.com/yohi/nexus/commit/fa66603d5100a7147d8f9d423fc4862d4c035e1e))
* ストレージ所有権レビュー指摘を修正 ([5ddbdec](https://github.com/yohi/nexus/commit/5ddbdec0019938c4bdb5bee0edf8a4e9c094b579))
* レビュー指摘の起動と所有権検証を修正 ([9fe66ec](https://github.com/yohi/nexus/commit/9fe66ec65675a8635986ac77921320ae7a1a5467))
* 性能実行の一時ディレクトリを保護 ([8f2765b](https://github.com/yohi/nexus/commit/8f2765bdedec3d2163afb2cf8a5f0fca6064987e))
* 拒否された子プロセスへの解放書き込みを防止 ([1448328](https://github.com/yohi/nexus/commit/1448328f4f67335b03fd1a6e91285972a4ae05ca))
* 起動失敗時のリソース解放と所有権資料を修正 ([6be6ffe](https://github.com/yohi/nexus/commit/6be6ffeaf839fe39f280a58d9e0ac7d28f0a9ad2))
* 起動時のlease検証と終了中reindexを修正 ([aca2546](https://github.com/yohi/nexus/commit/aca25460daba36f3bf3ac1904e71c258a2def7f9))

## [2.8.0](https://github.com/yohi/nexus/compare/v2.7.0...v2.8.0) (2026-11-09)


### Features

* add retrieval performance baselines ([bf4feec](https://github.com/yohi/nexus/commit/bf4feec5ad3e7903250a5f2134ec3155a0960a76))
* **nexus:** add read-only LSP protocol client ([3182fe1](https://github.com/yohi/nexus/commit/3182fe11cab9c7d3c5c02d57f28b8a8009317c52))
* **nexus:** add read-only LSP protocol client ([1b2e054](https://github.com/yohi/nexus/commit/1b2e05486cc8eeca1fe52ef7566990ae886b3b76))
* **nexus:** add read-only LSP protocol client ([0151e68](https://github.com/yohi/nexus/commit/0151e689ff1918b22c3c8045159945f58f0b9276))
* **nexus:** define LSP navigation contracts ([ee23eea](https://github.com/yohi/nexus/commit/ee23eeaa7ef84888908fe1fc0babcc7bbc02f75e))
* **nexus:** expose three LSP navigation tools ([e47b592](https://github.com/yohi/nexus/commit/e47b592267ca11ae10510cfa6ecccd148f7c58ac))
* **nexus:** expose three LSP navigation tools ([feb2012](https://github.com/yohi/nexus/commit/feb2012af071182ea798d8faf1624c8aaa09f74c))
* **nexus:** expose three LSP navigation tools ([25ef5c6](https://github.com/yohi/nexus/commit/25ef5c6c1c64813dee3c247dde0e53cd89201d7a))
* **nexus:** integrate worktree-local LSP navigation ([89c51e3](https://github.com/yohi/nexus/commit/89c51e30cb6253035c0e00cf3fbf1e8509ff567d))
* **nexus:** manage per-worktree LSP lifecycle ([e13c1ae](https://github.com/yohi/nexus/commit/e13c1ae0724e80421e31c1c828d646c708b0ff31))
* **nexus:** manage per-worktree LSP lifecycle ([ab1b684](https://github.com/yohi/nexus/commit/ab1b68487a556702b842a2ae23de0a9b03730421))
* **nexus:** require LSP config and owner trust ([1b4c3b4](https://github.com/yohi/nexus/commit/1b4c3b4a4692da1df5d50fddc0241a88e1e89090))
* **nexus:** validate current-source LSP targets and locations ([60e7773](https://github.com/yohi/nexus/commit/60e77732921b199c97968c81b4bcb8f2cc96ad97))
* **nexus:** verify LSP symbol navigation targets ([44d616c](https://github.com/yohi/nexus/commit/44d616cf4dffa0f84917bcf4a206b28c678c8f55))
* R5診断実行ゲートを安全化 ([9dd17e0](https://github.com/yohi/nexus/commit/9dd17e0d312b1aa8774404895e3604acb37726ee))
* 検索性能の診断計測を追加 ([a0a352a](https://github.com/yohi/nexus/commit/a0a352adb2b81c17255ff82cfe7b0dad41121232))


### Bug Fixes

* LSPの区切り文字と欠落ファイル分類を修正 ([37bada8](https://github.com/yohi/nexus/commit/37bada83c482df837489a62a22bba895b924e42a))
* LSP位置とシンボリックリンク検証を修正 ([5a23edd](https://github.com/yohi/nexus/commit/5a23eddbe62a5c45cd740a96a6702af7566335c5))
* LSP設定とtrust store判定を修正 ([ff9d8be](https://github.com/yohi/nexus/commit/ff9d8be4e213c47f3bafc1dd61b2b0fa66b42dd5))
* LSP通知の停止と起動競合を防止 ([4b874f7](https://github.com/yohi/nexus/commit/4b874f7ec5e14eeba5f062a98541bc29061167fc))
* **nexus:** align LSP line separator handling and fail-closed navigation ([4a03c8c](https://github.com/yohi/nexus/commit/4a03c8c857f36bd73d98a14cbff6a97a8e4c7ace))
* **nexus:** align LSP line separator handling and fail-closed navigation ([d93d96e](https://github.com/yohi/nexus/commit/d93d96e6de8e09645e17361cd5dc5e231e7fb8f5))
* **nexus:** fail closed on LSP-incompatible line terminators and missing lsp config ([8d6b9d8](https://github.com/yohi/nexus/commit/8d6b9d80d26d6a794fa7af81667d989c3ce70c6c))
* **nexus:** guard LSP child listeners before session init ([a556375](https://github.com/yohi/nexus/commit/a5563751f7a702938f2ffc95565512c25773204c))
* **nexus:** guard LSP child listeners before session init ([aeb81e6](https://github.com/yohi/nexus/commit/aeb81e6a29056c6dea8fdaa536395e146e6e19ab))
* **nexus:** LSP競合を解消してナビゲーションを統合 ([e1f7c5b](https://github.com/yohi/nexus/commit/e1f7c5bb66fa88a38d21fcadbfb43c7139132f71))
* **nexus:** reject malformed LSP location shapes ([f878ad9](https://github.com/yohi/nexus/commit/f878ad903b5cf4e6dfdfc8b3525697a92dc4accc))
* PR [#341](https://github.com/yohi/nexus/issues/341) の失敗checkを修正 ([57e2a80](https://github.com/yohi/nexus/commit/57e2a80a0bb97360b25ca423b1e08ac3af283f26))
* SonarCloudの品質ゲート指摘を修正 ([419a0c7](https://github.com/yohi/nexus/commit/419a0c7e5b3a44e9a18d2de930987549d9f23b31))
* SonarCloudの品質ゲート指摘を修正 ([2abecae](https://github.com/yohi/nexus/commit/2abecaec8b6a2a6d6ee277a38d34649b61113482))
* SonarCloud品質ゲートの指摘を修正 ([fdcd260](https://github.com/yohi/nexus/commit/fdcd26085577cfd9347844c40f8a4b8af4d322a1))
* SonarCloud品質ゲート失敗を修正 ([9f1834b](https://github.com/yohi/nexus/commit/9f1834b37c8e72aa4f954a36071e0a37fd330663))
* SonarのPromise拒否処理を整理 ([f663a8e](https://github.com/yohi/nexus/commit/f663a8ea254532e9fdee154131fe6baeff71a345))
* Sonarの非同期エラー指摘を修正 ([5ba70bb](https://github.com/yohi/nexus/commit/5ba70bbfb3ac58f4289e0e5fbb5bd69f055e344d))
* update gitignore ([7bd27fe](https://github.com/yohi/nexus/commit/7bd27fe97de092eb9ae91b1360b3fd19c37abea2))
* update gitignore ([373ada2](https://github.com/yohi/nexus/commit/373ada24916dd3b22b28bb7b53f4b685640e1b4e))
* Vitest関連の依存バージョンを同期 ([45d24f1](https://github.com/yohi/nexus/commit/45d24f1aa37902e9781301af7b93ec5d65c003c3))
* 古いホストスナップショットの失敗を記録 ([f643ffa](https://github.com/yohi/nexus/commit/f643ffa88db17ee1a16a1c5043ddd2d34b5245e2))
* 埋め込みキャッシュを設定互換性で分離 ([f910558](https://github.com/yohi/nexus/commit/f9105586915f7a99984dff49c5d4dde8d7a4f7f5))
* 埋め込みキャッシュを設定互換性で分離 ([deaf485](https://github.com/yohi/nexus/commit/deaf485946b0b50a1f18a2d0305ca0d9d50ab0ca))
* 埋め込みキャッシュを設定互換性で分離 ([6b077d6](https://github.com/yohi/nexus/commit/6b077d622911d6350926e29d01d1f21cf7fc0a32))
* 埋め込みキャッシュ互換性と境界仕様を更新 ([51c0a21](https://github.com/yohi/nexus/commit/51c0a21d909c65a9e05a21a0fba0d6e8886a2402))
* 性能計測の失敗処理を修正 ([40b8256](https://github.com/yohi/nexus/commit/40b82567b0d3f5ddedc477f908e495ebbc15d59e))
* 性能計測ブランチのマージ競合を解決 ([4951818](https://github.com/yohi/nexus/commit/49518185c1db57c13be8b85d6fd39dcd94b67d88))
* 性能計測レビュー指摘を修正 ([9f599e7](https://github.com/yohi/nexus/commit/9f599e70a6d0ceb633c7afde4847d920f2aba10a))
* 性能診断テストのLintと重複指摘を修正 ([937bcd1](https://github.com/yohi/nexus/commit/937bcd12d8de35ce0af1da08659d9ffd8c24797e))
* 未登録の除外パスを正しく分類 ([0683db1](https://github.com/yohi/nexus/commit/0683db192ec15eeeb627f4bf0b2f67984294f298))
* 本番依存の脆弱性を修正 ([7c7208a](https://github.com/yohi/nexus/commit/7c7208ad08ce27724521cb40adde3780ec79be7c))
* 本番依存の脆弱性を解消 ([7c5bcce](https://github.com/yohi/nexus/commit/7c5bcce82a8a49c925b2a6a247f0e3b99d070569))
* 診断ゲートのレビュー指摘を修正 ([7ad46e0](https://github.com/yohi/nexus/commit/7ad46e0c8c80a05edd55b703503dd84acdf56e92))
* 診断コンテキスト外のインデックス処理を維持 ([7e3bead](https://github.com/yohi/nexus/commit/7e3beadcffc3cf71956a0b86c56a604647bd5020))
* 読み取り不能時の性能計測フィンガープリントを安定化 ([b02dacd](https://github.com/yohi/nexus/commit/b02dacd82d8e0556a1896070beb545e45b68805f))

## [2.7.0](https://github.com/yohi/nexus/compare/v2.6.0...v2.7.0) (2026-10-04)


### Features

* **indexer:** 構造化フルリビルド時に構文解析エラー発生で早期中断するよう変更 ([5d23982](https://github.com/yohi/nexus/commit/5d23982c6810abda72f1940870a7d103db278a6b))
* **indexer:** 構造化フルリビルド時の構文解析エラー早期中断とドキュメント最適化 ([f7d9c35](https://github.com/yohi/nexus/commit/f7d9c35b68aa4d22463ced514566b275103a2904))


### Bug Fixes

* implement ([596d643](https://github.com/yohi/nexus/commit/596d643dc6a67aa5fc07be0f072f76ef6e150d5a))
* issue [#296](https://github.com/yohi/nexus/issues/296) ([df53372](https://github.com/yohi/nexus/commit/df5337273cd06bad066c00b40878863002de5122))

## [2.6.0](https://github.com/yohi/nexus/compare/v2.5.0...v2.6.0) (2026-09-29)


### Features

* dashboard /status エンドポイントをループバック metrics サーバーに追加 ([65992e4](https://github.com/yohi/nexus/commit/65992e4baf123c86c622043f909a5d981842220b))
* dashboard 用 side-effect-free snapshot ビルダーを追加 ([7f37ab2](https://github.com/yohi/nexus/commit/7f37ab2ca45be53c049a7fda824231265304c7d0))
* **dashboard:** 5ビュー、ナビゲーション、狭幅レイアウトを実装 ([34f91c8](https://github.com/yohi/nexus/commit/34f91c82d6ed0e3da3f5153f31781d3239610464))
* **dashboard:** 5分間メトリクス履歴リングバッファと sparkline を追加 ([62f0484](https://github.com/yohi/nexus/commit/62f04840e992f19306be73a229064d6cbb009968))
* **dashboard:** dashboard 用 status 型定義を追加 ([a1b847d](https://github.com/yohi/nexus/commit/a1b847dbe66226f6e03d4122916d5f3dfca490cd))
* **dashboard:** ValueState, readiness, Attention ユーティリティを追加 ([0bf7cc9](https://github.com/yohi/nexus/commit/0bf7cc91f6d26ffe85ee7f1005506da023a07ee0))
* **dashboard:** ポーリング hook とエンドポイント discovery を追加 ([c861a91](https://github.com/yohi/nexus/commit/c861a91577b887406268c25388d87d8e3783adfa))
* PluginRegistry にランタイム既知のヘルスキャッシュを追加 ([35704bc](https://github.com/yohi/nexus/commit/35704bcc3cff497949bf9cd5746c69e6d3f4938d))
* ダッシュボードの可視性と指標表示を改善 ([f8c1c6b](https://github.com/yohi/nexus/commit/f8c1c6b117945f4aad7790aabdb6efaec8460058))


### Bug Fixes

* **dashboard:** Task 8 レビュー指摘を修正（layout 利用、MetricPanel 装飾抑制、ナビゲーションテスト強化） ([b3ff8fe](https://github.com/yohi/nexus/commit/b3ff8fef2c617492960f3323e7a44f3bec6a306a))
* **dashboard:** エンドポイント再検出とポーリングを安定化 ([78b1fab](https://github.com/yohi/nexus/commit/78b1fab376ef6f792299294d375dc86e7685ef2d))
* **dashboard:** 新しい useMetrics 契約と ESLint ルールに合わせて既存ファイルを修正 ([2fe4c0b](https://github.com/yohi/nexus/commit/2fe4c0bc82fdf9b6f5e379e96e7bec8e4ee5cc25))
* SonarのPATH脆弱性指摘に対応 ([45dcf25](https://github.com/yohi/nexus/commit/45dcf25341327526fa43cae5c1c20bcbb19647dc))
* ダッシュボードの指標表示と初期探索を修正 ([85ac3f6](https://github.com/yohi/nexus/commit/85ac3f6ef2da742e0d18a4777f14bbaa92d712e6))

## [2.5.0](https://github.com/yohi/nexus/compare/v2.4.0...v2.5.0) (2026-09-18)


### Features

* Agent Skillsの正規レイアウトへ移行 ([1cd3374](https://github.com/yohi/nexus/commit/1cd33742559a6774526ceb60ef5317fa48791c1a))
* Agent Skillsの正規レイアウトへ移行 ([3a4206a](https://github.com/yohi/nexus/commit/3a4206a4e81da2648f75e477818186f59747f070))
* MCPツール検証コマンドを追加 ([6e89923](https://github.com/yohi/nexus/commit/6e899239c4058c99ec08d42352e2ae56be54739e))
* MCPツール検証とE2E CIを追加 ([192cfc4](https://github.com/yohi/nexus/commit/192cfc48bdc6a5b60cbccfdc09ad469bf43f5764))


### Bug Fixes

* MCPセッション終了処理を修正 ([af9be19](https://github.com/yohi/nexus/commit/af9be194549b62bb204e059180d8f423fe06f13a))
* MCPツール検証の完了判定を厳格化 ([1ae0551](https://github.com/yohi/nexus/commit/1ae055144b4755870312a05b107eda9aca723df3))
* 削除済みセットアップ計画書への参照を除去 ([0e150e7](https://github.com/yohi/nexus/commit/0e150e7d01758cef2b8b360d7a9edbf506facf0e))
* 構造化indexの完了状態を同期 ([304a367](https://github.com/yohi/nexus/commit/304a36772e7fcf7b591861d925a7f9a9edf420fe))

## [2.4.0](https://github.com/yohi/nexus/compare/v2.3.0...v2.4.0) (2026-09-16)


### Features

* Claude Code プラグインへ Skill を同梱 ([3445a08](https://github.com/yohi/nexus/commit/3445a08348ca59a831b44ec0199790c15107ef17))

## [2.3.0](https://github.com/yohi/nexus/compare/v2.2.2...v2.3.0) (2026-09-15)


### Features

* **plugins:** register new language plugins and add Python .pyi coverage ([df0b72c](https://github.com/yohi/nexus/commit/df0b72c87d206deb6bf9ed34e82b18144929dcff))
* **plugins:** register new language plugins and add routing tests ([fdac4d4](https://github.com/yohi/nexus/commit/fdac4d4eb34c947051d28d8291947f29a7e26604))
* **plugins:** register new language plugins and add routing tests ([c6404ca](https://github.com/yohi/nexus/commit/c6404ca51786a862f35b6800938df443b74ad85a))
* **structured-index:** TypeScript プラグインで .mjs/.cjs/.mts/.cts をサポート ([d2a2bee](https://github.com/yohi/nexus/commit/d2a2bee5c463e39ee1c3ddf1c2d1328dc31c2261))
* **structured-index:** TypeScript プラグインで .mjs/.cjs/.mts/.cts をサポート ([39dbdb1](https://github.com/yohi/nexus/commit/39dbdb10c0bf6107d462a34f08963da4c1927fd2))
* **structured:** add C structured parser ([d21459a](https://github.com/yohi/nexus/commit/d21459a1a80725873b596bdf806ea5603834e5d5))
* **structured:** add C structured parser ([fa234dd](https://github.com/yohi/nexus/commit/fa234ddaa1a0892190dadd4729137d8c84acc908))
* **structured:** add C# structured parser ([e0fef84](https://github.com/yohi/nexus/commit/e0fef84595ea3deede0263786002e6ed8aede580))
* **structured:** add C# structured parser ([a90e231](https://github.com/yohi/nexus/commit/a90e231c6aba435a77ee38e22c8904f6130cc155))
* **structured:** add Java structured parser ([c716fc8](https://github.com/yohi/nexus/commit/c716fc88e645eb0f3ee8681eb526b8ad9d8e36fe))
* **structured:** add Java structured parser ([7c83ffc](https://github.com/yohi/nexus/commit/7c83ffc400279fc390667bf2c54ac65d56b2f46f))
* **structured:** add Rust structured parser ([2882fee](https://github.com/yohi/nexus/commit/2882fee969fcb3c96cf334c7530dfa106e92681e))
* **structured:** add Rust structured parser ([625fc16](https://github.com/yohi/nexus/commit/625fc16875c5318feede6429332efa2d9efca977))
* **structured:** add Rust, Java, C#, C, and C++ structured parsers ([88f594f](https://github.com/yohi/nexus/commit/88f594ff01729bf498017ce6305ebcbc6fcd2ce7))
* **structured:** add SymbolKind extensions, .pyi support, and grammar dependencies ([71d64c9](https://github.com/yohi/nexus/commit/71d64c9133766adf9902548815bde720c63292d7))
* **structured:** add SymbolKind extensions, .pyi support, and tree-sitter grammar dependencies ([db2da4e](https://github.com/yohi/nexus/commit/db2da4ecc0fa4f35bc80f21b018f5228d7053316))
* **structured:** C++構造化パーサーを追加 ([6b6e403](https://github.com/yohi/nexus/commit/6b6e403027212969dbef4152f817195a03b69fcb))
* **structured:** C++構造化パーサーを追加 ([ebafd58](https://github.com/yohi/nexus/commit/ebafd5841d826c0afc75afd80c00408d610fc82c))


### Bug Fixes

* final review findings for empty C++ files, shadow orphan cleanup, docs ([d979e1c](https://github.com/yohi/nexus/commit/d979e1c2642c583bda5b7bd0517bafe865b086c6))
* peer dependency 解決を明示化 ([0c4a524](https://github.com/yohi/nexus/commit/0c4a524fbe915364dfa147834bac3d713f15727b))
* **pipeline:** keep ok import-only structured files as work ([9e6b485](https://github.com/yohi/nexus/commit/9e6b4857402f52e3548da9f2ea75dbe35896cb6d))
* **pipeline:** keep ok import-only structured files as work ([ebccd42](https://github.com/yohi/nexus/commit/ebccd42a5971ce60948c31144b7f97d80f667902))
* **pipeline:** make full rebuild atomic and keep ok import-only files ([3d20721](https://github.com/yohi/nexus/commit/3d20721a5aeee83dc244033c05856a909cb22644))
* **pipeline:** make full rebuild atomic with legacy vector shadow table ([845f4ea](https://github.com/yohi/nexus/commit/845f4eae75acfe7b022274b850620ba88f16b870))
* **pipeline:** make full rebuild atomic with legacy vector shadow table ([54b52fb](https://github.com/yohi/nexus/commit/54b52fb31a528dad9e8aabdd7eee99967e5faad1))
* Sonarの重複コードと複雑度違反を解消 ([4cbe5cf](https://github.com/yohi/nexus/commit/4cbe5cf731d3b455173eed896809940a8e306e5a))
* Sonar品質ゲート違反を解消 ([f3ff73b](https://github.com/yohi/nexus/commit/f3ff73bb12155c180907b1649ff21a00ac4c99ef))
* Sonar品質ゲート違反を解消 ([864715c](https://github.com/yohi/nexus/commit/864715c80bff11af3423400788e408d7e1bfd51d))
* **storage:** legacy shadowスワップ後もchunksテーブルの存在を保証 ([8c5d643](https://github.com/yohi/nexus/commit/8c5d6432a570cfceaab4ac947388081384e064ba))
* **storage:** legacy shadowスワップ後もchunksテーブルの存在を保証 ([f12fabd](https://github.com/yohi/nexus/commit/f12fabdaf0d7286c3fa2726bbae22ae18ae61922))
* **structured:** C++の壊れたコンテナ処理を補正 ([fd39718](https://github.com/yohi/nexus/commit/fd39718e6b6f8cbe8f30ad6d34afd6fbcba33bea))
* **structured:** C++の壊れたコンテナ処理を補正 ([e69f81b](https://github.com/yohi/nexus/commit/e69f81b3672e8a7eaf4a8875c2283fc0dd92062c))
* **structured:** C++の構文ガードを復元 ([224ebf4](https://github.com/yohi/nexus/commit/224ebf41627c3cd437df3a944f844ff2f5dae6ef))
* **structured:** C++の構文ガードを復元 ([51deadb](https://github.com/yohi/nexus/commit/51deadbc8d8910b74d5a082b8ffebe32e92429dc))
* **structured:** guard C declaration containers ([bbaa1f0](https://github.com/yohi/nexus/commit/bbaa1f09de5af5806d92f1434af194cf78786366))
* **structured:** guard C declaration containers ([6398c1f](https://github.com/yohi/nexus/commit/6398c1fce1896767f7279f47891504003d611adf))
* **structured:** pin tree-sitter-c via override and add .npmrc for legacy-peer-deps ([c449636](https://github.com/yohi/nexus/commit/c449636fd11656d2026edd449da6dfb8cc760aca))
* **structured:** skip syntax-error containers when collecting Rust type candidates ([431b540](https://github.com/yohi/nexus/commit/431b540c05d123ba094563ede09fdcbee3e98f52))
* **structured:** skip syntax-error containers when collecting Rust type candidates ([822bc4f](https://github.com/yohi/nexus/commit/822bc4f719f8ff6e42d5e3eb9b5c842b2a361004))
* TypeScript fixture の依存値参照を修正 ([022a4a7](https://github.com/yohi/nexus/commit/022a4a716f3b5d62c6c0e8139280deb26b167c1b))
* ドキュメント検証テストの期待値を現行方針に同期 ([6060f70](https://github.com/yohi/nexus/commit/6060f705b819a0c8c983b892a167ab44279f48c3))
* パイプラインのリカバリ境界とベクトル検証を修正 ([cca49d6](https://github.com/yohi/nexus/commit/cca49d6c482f0190006a0302e00543caf6609734))
* フルリビルドのクラッシュリカバリを永続化 ([4fc393f](https://github.com/yohi/nexus/commit/4fc393f20576348e3317e9b44840d7ea00d80eee))
* フルリビルドのベクトル復旧を永続化 ([9fdffcd](https://github.com/yohi/nexus/commit/9fdffcde7f29799b7f9210daab8f86d2875e242d))
* フルリビルドの全インデックス rollback を保証 ([52b382f](https://github.com/yohi/nexus/commit/52b382f650fa37855e0f751ad071f2ae45edf4ad))
* フルリビルドへMerkleスナップショットを引き渡す ([a186bf4](https://github.com/yohi/nexus/commit/a186bf40a36da9d48a4536765c8fb43b96a0a4bf))
* フルリビルド後のlegacy shadow解放を修正 ([d066f26](https://github.com/yohi/nexus/commit/d066f26f3807731081e68bd272c4c73ba157c458))
* フルリビルド復旧と構造化カタログの整合性を修正 ([06ea896](https://github.com/yohi/nexus/commit/06ea8969023dc7b1f96975129e879356f93e3bcb))
* 埋め込み API キーの通信先を HTTPS に制限 ([02ee89f](https://github.com/yohi/nexus/commit/02ee89f549ca2dcf0023b1c3a5a5ead3599b1c49))
* 未使用の構造化支援コードを削除 ([6e72893](https://github.com/yohi/nexus/commit/6e72893b30cc56f9f49b50a9ecb9f23962bdf11a))
* 構造化 import の alias と self を補正 ([2c20342](https://github.com/yohi/nexus/commit/2c20342ac71937604ec06c038ab1445ead8d9af9))
* 構造化言語プラグイン解析を修正 ([06847e8](https://github.com/yohi/nexus/commit/06847e86b3ee8ee856b8d1e043df9f264e32fbb4))

## [2.2.2](https://github.com/yohi/nexus/compare/v2.2.1...v2.2.2) (2026-09-07)


### Bug Fixes

* 再インデックス完了前のストア解放を防止 ([ab90880](https://github.com/yohi/nexus/commit/ab90880433cd743219e98323d506bb5b286f98b5))
* 自動リインデックス完了後にパイプラインを停止 ([703a3e8](https://github.com/yohi/nexus/commit/703a3e833b1dce0d7a33bcd1ae562dc9230d81d9))
* 自動リインデックス終了時の停止順を修正 ([9f46c4d](https://github.com/yohi/nexus/commit/9f46c4d57c973e8acfe87371b19a222c944dfb54))
* 自動リインデックス終了時の停止順を修正 ([2489435](https://github.com/yohi/nexus/commit/2489435f65f139d076b2c0a685f091a5b54dc5ea))

## [2.2.1](https://github.com/yohi/nexus/compare/v2.2.0...v2.2.1) (2026-09-07)


### Bug Fixes

* CLIの到達不能なreturnを削除 ([1a8e04a](https://github.com/yohi/nexus/commit/1a8e04afe4b67abcadfe91ee4d1111808c3e27da))
* Ollamaロック待機に上限と進捗表示を追加 ([8888576](https://github.com/yohi/nexus/commit/888857653755d1b9c2961c7972e69d6d952fa09e))
* Ollamaロック待機に上限と進捗表示を追加 ([afcb821](https://github.com/yohi/nexus/commit/afcb8215b238b0882255a1b994494c15d001d319))
* Ollamaロック待機の進捗ログを追加 ([1212a68](https://github.com/yohi/nexus/commit/1212a68cf56c1de686ba486e495c21866b7b72cd))
* Ollamaロック待機の進捗ログを追加 ([e017e79](https://github.com/yohi/nexus/commit/e017e7925f4f9d5006ed208e10ab54082acf99db))
* グローバルロックのタイムアウト判定を修正 ([24d216f](https://github.com/yohi/nexus/commit/24d216f18173e9069d962c02a67bdae9e39e5a17))
* 進捗表示とCLI終了処理を修正 ([f8c1731](https://github.com/yohi/nexus/commit/f8c1731b284905be3d88157b419d012fe45596ce))

## [2.2.0](https://github.com/yohi/nexus/compare/v2.1.0...v2.2.0) (2026-09-04)


### Features

* get_file_outlineでsource-freeシンボル一覧を返せるようにcatalog拡張 ([5c35357](https://github.com/yohi/nexus/commit/5c35357118cc98957113f1392533ae28dcc5ee78))
* Go構造パーサをTree-sitter化し、legacy出力との互換レイヤーを追加 ([fd5a989](https://github.com/yohi/nexus/commit/fd5a98913f63e5f1b6c73153050003608c3521d2))
* Go構造パーサをTree-sitter化し、legacy出力との互換レイヤーを追加 ([b35b8f9](https://github.com/yohi/nexus/commit/b35b8f9ee72f1099c914ffa1f7f71e4813e7c86c))
* Python structured parserをTree-sitter化 ([21a42dc](https://github.com/yohi/nexus/commit/21a42dc929766fc5ee90fdac132b69364092b9ab))
* Python structured parserをTree-sitter化 ([d39b346](https://github.com/yohi/nexus/commit/d39b34643933baeccf5c4ceed2f4d3eb8128c772))
* SQLite にstructured catalogを保存 ([67996de](https://github.com/yohi/nexus/commit/67996de8275377329236ae54114602c6634fbe74))
* SQLite にstructured catalogを保存 ([a66fd8a](https://github.com/yohi/nexus/commit/a66fd8aa1f346c509138fd29d18b251033ce4546))
* structured context のトークン計測を追加 ([07b5106](https://github.com/yohi/nexus/commit/07b5106b19e39d4603b05069cbdf2ae7c537b31a))
* structured context のトークン計測を追加 ([d25e662](https://github.com/yohi/nexus/commit/d25e662e5f2432d476179ccc5c4c44c3a9ac3dc6))
* structured full rebuildの整合性を保証 ([0626b82](https://github.com/yohi/nexus/commit/0626b82ffcaf9bc2a0ec994808fb3f7cd3225620))
* structured generationの段階的更新を追加 ([9ffc72f](https://github.com/yohi/nexus/commit/9ffc72fe786d1148337c2aca4d279cfdf239e889))
* structured indexingの競合を統合 ([153f891](https://github.com/yohi/nexus/commit/153f891e7d2dc3aa253def7c6ec457518c231f6e))
* structured symbol catalog 契約を追加 ([bcea091](https://github.com/yohi/nexus/commit/bcea09182c9b59be37471b66205b576818457ab6))
* structured symbol catalog 契約を追加 ([0827e1b](https://github.com/yohi/nexus/commit/0827e1b6220b5910c3da3960ed528f1fe33babd9))
* structured symbol 契約を追加 ([822c88a](https://github.com/yohi/nexus/commit/822c88ac35268ad6488996f609bf860a2e2887ef))
* structured symbol 契約を追加 ([f3621c2](https://github.com/yohi/nexus/commit/f3621c278ae1ee0f796b12e42ba9518e72d6c870))
* StructuredIndexCoordinator を IndexPipeline に統合 ([c764598](https://github.com/yohi/nexus/commit/c764598886ddc645ca503cba3cb3b77f38ff841a))
* symbol contextのbudget制御を追加 ([36b711c](https://github.com/yohi/nexus/commit/36b711c2dedb5eb22d7a69abd56df9db9d8d9142))
* TypeScript structured parserを追加 ([3eec0f2](https://github.com/yohi/nexus/commit/3eec0f221254d8d1fd60a892646e54540bfb0de5))
* TypeScript structured parserを追加 ([0838c44](https://github.com/yohi/nexus/commit/0838c44898cee88f2d0a4d859a11d3b6673e6f20))
* 検索chunkにstructured generationを関連付け ([7d2c615](https://github.com/yohi/nexus/commit/7d2c615f304d4ae0bf513bbec40c0b254e5f7f0a))
* 検証済みsymbol source取得を追加 ([834bfca](https://github.com/yohi/nexus/commit/834bfca2f5139ec3599202eeff7c6daca2b0d1af))
* 構造化symbol検索のMCPツール3種を公開 ([7335925](https://github.com/yohi/nexus/commit/7335925f8ee58c594c4c877638a521ca62cbb1fc))
* 構造化検索のメトリクスを追加 ([a43c9bf](https://github.com/yohi/nexus/commit/a43c9bfa126f9de41d852fd6c4c40fb8e81231ea))


### Bug Fixes

* CIとSonarCloudの品質ゲート失敗を修正 ([5eced14](https://github.com/yohi/nexus/commit/5eced14d2ba3f99734f668d208aeeec7f30497e5))
* DLQ埋め込み失敗の復旧判定を修正 ([e58cee2](https://github.com/yohi/nexus/commit/e58cee2c16f5eb2f5ccff3a3ba5658368fd739a5))
* expose tokenizer provenance ([3ac5c0b](https://github.com/yohi/nexus/commit/3ac5c0bb5da7ab3e5a8ba05b7da81ff84ec3a97d))
* expose tokenizer provenance ([b4fc335](https://github.com/yohi/nexus/commit/b4fc335c7db1ce290f8bb7d6d0e8fc335ab12a5f))
* generationIdの保存経路を修正 ([5ff142a](https://github.com/yohi/nexus/commit/5ff142ab4068e53e1e1280508826a317442868ce))
* getSymbolContext の imports 配列から rawSource 重複を削除 ([f114d73](https://github.com/yohi/nexus/commit/f114d73509207526259e8d299a3b4660f08460f0))
* Go識別子の公開判定を修正 ([b403fd8](https://github.com/yohi/nexus/commit/b403fd85ed2351a21e5e911893baba69e741bff9))
* npm監査の一時的な通信失敗を再試行 ([8bca6c2](https://github.com/yohi/nexus/commit/8bca6c2a3051d7993e2f8e444d72287d430e9359))
* Python構造パーサのレビュー指摘を修正 ([62dfbcc](https://github.com/yohi/nexus/commit/62dfbcce565f70b5a28eab773277176ffbefdd12))
* Python構造パーサのレビュー指摘を修正 ([b2ae75d](https://github.com/yohi/nexus/commit/b2ae75df219f6b338ed2308c0dd0abeec2996eb4))
* Python構造パーサのレビュー指摘を修正 ([45d358f](https://github.com/yohi/nexus/commit/45d358fb9298059406a04a628e4f3e6e319776d3))
* Python構造パーサのレビュー指摘を修正 ([31cdcb7](https://github.com/yohi/nexus/commit/31cdcb74cdd79f1d7dc3ded92af30b791d702bd4))
* restore structured result statuses ([bf346dc](https://github.com/yohi/nexus/commit/bf346dceb778fadfabff32c7f133cb2706ffa9e7))
* restore structured result statuses ([9d7f878](https://github.com/yohi/nexus/commit/9d7f87849246f813d9f5e45e60da2ed0a4b1e704))
* SonarCloudのビット演算指摘を解消 ([e7fd427](https://github.com/yohi/nexus/commit/e7fd427e46591ea69f839bdb3c11a1249c42efc6))
* SQLite structured catalogレビュー指摘を修正 ([db06bf5](https://github.com/yohi/nexus/commit/db06bf5a6040c3519681e947ea1efc09261e9658))
* SQLite structured catalogレビュー指摘を修正 ([cdbd1e7](https://github.com/yohi/nexus/commit/cdbd1e7ec9e46c880f94e1a10d47f5c047fc79cc))
* structured catalogのSQLite移行を補完 ([0992aa9](https://github.com/yohi/nexus/commit/0992aa973fff305795116e64dfcc6fae86ed8073))
* structured catalogのSQLite移行を補完 ([41228db](https://github.com/yohi/nexus/commit/41228db9d9091017ead2c1d363c2cbfb9d99f336))
* structured catalogの整合性を修正 ([a4d609f](https://github.com/yohi/nexus/commit/a4d609fd7bc5a6f9f4262f4cbc18b5ccf60d604b))
* structured catalog再ステージを冪等化 ([db31756](https://github.com/yohi/nexus/commit/db3175676c100f722863564c000252e69ef89601))
* structured catalog再ステージを冪等化 ([56bcfc1](https://github.com/yohi/nexus/commit/56bcfc152033f95ce72abd01d8ef631dfa58784d))
* structured indexingのレビュー指摘を修正 ([f669446](https://github.com/yohi/nexus/commit/f6694461c79ad1b6503300b5253cb4029b193f8d))
* structured parse の取得可能性を正規化 ([3a9dc53](https://github.com/yohi/nexus/commit/3a9dc53dd762e04423762be322c45a0cbc7b23bb))
* structured parser の UTF-8 byte offset を修正 ([6a1dae5](https://github.com/yohi/nexus/commit/6a1dae540f90cc2ce62c090c21db6b4d72c353bb))
* structured parser のレビュー指摘を修正 ([39a5281](https://github.com/yohi/nexus/commit/39a52818445f47a5c826e08b0482a0ce7dd571e9))
* structured 契約と hash テストを修正 ([c472d27](https://github.com/yohi/nexus/commit/c472d273d81051a0eb8c81db2834551857b4ab77))
* structured 契約と hash テストを修正 ([68f0b8c](https://github.com/yohi/nexus/commit/68f0b8cd2cd484299e705b23da9c5897adc489a9))
* TypeScript parserのAPIベース境界判定を修正 ([1287aa9](https://github.com/yohi/nexus/commit/1287aa9b1a5afd097f6dc1847d9d276fbcdf8fc4))
* TypeScript parserのAPIベース境界判定を修正 ([44e6b9b](https://github.com/yohi/nexus/commit/44e6b9b1e84a5d24cf4301af03d606053ee4b4ed))
* TypeScript structured parserのレビュー指摘を修正 ([5c7feb7](https://github.com/yohi/nexus/commit/5c7feb7454b8ee30edd416711f4e0dd5777fefab))
* TypeScript structured parserのレビュー指摘を修正 ([378cb6a](https://github.com/yohi/nexus/commit/378cb6a2726a1cc2081256d81d17ad35642c73cb))
* TypeScript変数フラグ判定を修正 ([f30e709](https://github.com/yohi/nexus/commit/f30e709d2c181f5eab18a0f14c010a15c4d99fd7))
* TypeScript構造化成果物の境界と解決を厳密化 ([72e6d1b](https://github.com/yohi/nexus/commit/72e6d1b5890373581603a914652a2277de73798e))
* TypeScript構造化成果物の境界と解決を厳密化 ([f6a5dbd](https://github.com/yohi/nexus/commit/f6a5dbde0be379fc1e6916607da691e81f23e90c))
* TypeScript構造解析の境界とfixtureを拡充 ([b7c8607](https://github.com/yohi/nexus/commit/b7c86074c01fdf562ff9f94c1fbad0d7c3e6f53b))
* TypeScript構造解析の境界とfixtureを拡充 ([056a93a](https://github.com/yohi/nexus/commit/056a93a82ba566f8344d8dbaea3b281e3e1757ec))
* v1 adapter で integer フィールドの maximum 検証を適用 ([08dd5c3](https://github.com/yohi/nexus/commit/08dd5c3a22c11eebb3847ba30ab42d1456e596a7))
* 不要な型アサーションを削除 ([b706e88](https://github.com/yohi/nexus/commit/b706e880ea1851eb4b038269f4fa2623b26f63b3))
* 本番依存関係の監査脆弱性を修正 ([4a0f4cb](https://github.com/yohi/nexus/commit/4a0f4cbbdf93a9c70e48cc6e79a5453c7e84ac94))
* 構造化DLQ回復経路を統合 ([806f290](https://github.com/yohi/nexus/commit/806f290b25427072a95192e157d50343e5a86245))
* 構造化インデックスの再構築整合性を修正 ([efa7f99](https://github.com/yohi/nexus/commit/efa7f99a890faf76fc224434063f3ed42ba304df))
* 構造化インデックスの増分リネームを再構築 ([c9be1db](https://github.com/yohi/nexus/commit/c9be1dba140fe9947ea77a2494168a61a0b26600))
* 構造化インデックスの整合性を修正 ([e89af7a](https://github.com/yohi/nexus/commit/e89af7a5bd0b12df9134ecc1e100f1f508ceab23))
* 構造化インデックスの退役と完全性を修正 ([c538126](https://github.com/yohi/nexus/commit/c5381260928b91d8089933ba0c1d853ebc0de538))
* 構造化再構築の失敗保護とサイズ超過退役を修正 ([8a5bb07](https://github.com/yohi/nexus/commit/8a5bb07d7f4f3c8b30c15fa599e5ce63181f9a81))
* 構造化再構築状態の検証とインクリメンタルパース失敗保護を是正 ([82c3808](https://github.com/yohi/nexus/commit/82c38087b43c716166444a49c01cab8e276db915))
* 構造化再構築状態の検証とインクリメンタルパース失敗保護を是正 ([0fcb1d9](https://github.com/yohi/nexus/commit/0fcb1d9c511446d799c1a4e67f566819ebfca59a))
* 構造化取得成功レスポンスに reindexRequired: false を明示的に付与 ([10c4129](https://github.com/yohi/nexus/commit/10c4129b59852aabd76ebd88594644e4a7ecc681))
* 構造化検索の埋め込み整合性と失敗メタデータを修正 ([6ab5b01](https://github.com/yohi/nexus/commit/6ab5b0151d1e8dcae4e4f42c83a8b3ba0d044a83))
* 構造化検索の整合性と検証を修正 ([45ceb6e](https://github.com/yohi/nexus/commit/45ceb6e2e3c214c3d93b8fdf9b9c62c641ea2747))
* 構造化検索の設計書との乖離を修正 ([0abf1ed](https://github.com/yohi/nexus/commit/0abf1edf26d5bc276e6ca91f2436a1e829284cbe))
* 構造化検索の鮮度検証とステータスコードを修正 ([967af2a](https://github.com/yohi/nexus/commit/967af2a562e5729178828b8eb173205eb5ced1e6))
* 構造化検索識別子の伝播を修正 ([8ba85bd](https://github.com/yohi/nexus/commit/8ba85bd0fdde4080ece193386f20546ca9908a07))
* 除外対象パスの構造化取得ステータスをexcludedに是正 ([5b04259](https://github.com/yohi/nexus/commit/5b0425938f94c5a7335d0c7e543b469f3963fac9))

## [2.1.0](https://github.com/yohi/nexus/compare/v2.0.0...v2.1.0) (2026-08-22)


### Features

* DLQとIndex完了記録を原子的に処理 ([9899836](https://github.com/yohi/nexus/commit/98998367551331841d3cf9ca02c4dfd72ddf2910))
* DLQとIndex完了記録を原子的に処理 ([3d9cee8](https://github.com/yohi/nexus/commit/3d9cee850cde63fc6c989ec083933befcca507de))
* post-scanイベントキューを追加 ([66eb71a](https://github.com/yohi/nexus/commit/66eb71a346cf31cedc4fdd1da38cd338d1fc969a))
* post-scanイベントキューを追加 ([5314545](https://github.com/yohi/nexus/commit/53145455c428154bee79274e5a967a9449326329))
* 起動失敗状態とローカル HTTP 検証を強化 ([6c8caa1](https://github.com/yohi/nexus/commit/6c8caa197606c9f0fdcedad1933a5682cfe826c8))
* 起動時バックグラウンドIndexを実行 ([0cd8d01](https://github.com/yohi/nexus/commit/0cd8d01224b1ded4292735d95aed3d493dc053d0))
* 起動時バックグラウンドIndexを実行 ([c6e0cbb](https://github.com/yohi/nexus/commit/c6e0cbb8cfa64908547710040221d0d84a5e7c1e))


### Bug Fixes

* EventQueue の full-scan 復旧を修正 ([24891f8](https://github.com/yohi/nexus/commit/24891f848f02e583b6c80692e387d2c140e07601))
* post-scanキューの上限と転送失敗処理を修正 ([c60243c](https://github.com/yohi/nexus/commit/c60243c8d542058f569afbdd5f32c1a8387c365f))
* reindex完了状態とDLQ競合を修正 ([51a27eb](https://github.com/yohi/nexus/commit/51a27eb3e79375eb3a8b6b121a0c228ded6f296b))
* reindex理由を伝播してDLQ競合を検証 ([947aa96](https://github.com/yohi/nexus/commit/947aa9633e948947991dcc7ae24188548ae4fb31))
* v2のloopback検証と再インデックス競合を修正 ([300a9d1](https://github.com/yohi/nexus/commit/300a9d10d3a4ad879f95e7760dfe891ccdb441e8))
* バックグラウンドインデックスのライフサイクルを修正 ([8332337](https://github.com/yohi/nexus/commit/83323371ab7bd148280f13b126b19f35369dc93a))
* バックグラウンドインデックスのライフサイクルを修正 ([20b8157](https://github.com/yohi/nexus/commit/20b815706445ef95fd81bc768c369301d8750034))
* バックグラウンドインデックス処理の競合を解消 ([4b461c4](https://github.com/yohi/nexus/commit/4b461c4a46907b84387dfb9a0116b30445fa5d6a))
* 初期化エラーのv2コード分類と仕様文書を更新 ([339a832](https://github.com/yohi/nexus/commit/339a832d73ac6db16aae4a17016ed4af5fe45a91))
* 起動時自動インデックス中の手動再インデックス競合を解消 ([51de1ec](https://github.com/yohi/nexus/commit/51de1ec63ba34a2054c7c0192c2d2ec59f88132c))

## [2.0.0](https://github.com/yohi/nexus/compare/v1.31.5...v2.0.0) (2026-08-14)


### ⚠ BREAKING CHANGES

* **v2:** MCP プロトコル v2 への移行に伴い、v1 で公開していた MCP ツール仕様・CLI オプション・設定キー・HTTP トランスポートが 後方互換性のない形で変更されます。v1 から移行する場合は docs/setup.md, docs/mcp-tools.md, docs/configuration.md を参照してください。

### Features

* **bin:** nexus serve サブコマンドの引数解析と実行を追加 ([3272d84](https://github.com/yohi/nexus/commit/3272d8495e97589819d570457575f244c51fea1e))
* **bin:** nexus.ts に serve サブコマンドを配線 ([7742e59](https://github.com/yohi/nexus/commit/7742e59900cce4bd31dce6eb8399ed53723a78eb))
* **config:** HTTP v2 向け設定ブロックと SDK v2 依存パッケージを追加 ([273e0bf](https://github.com/yohi/nexus/commit/273e0bf8d2743d8ceae917e57a275eef7ebbcd4f))
* **config:** HTTP v2 設定ブロックと SDK v2 依存パッケージを追加 ([1770296](https://github.com/yohi/nexus/commit/1770296c06c695689636db1f2f4e8be0ec5d4780))
* **http:** MCP v2 HTTP ハンドラとローカル検証を追加 ([ff59c79](https://github.com/yohi/nexus/commit/ff59c791e6e6bb99acead1fda2787c8c20db4224))
* **registry:** SDK 中立ツールレジストリと v1/v2 アダプタを追加 ([75c99be](https://github.com/yohi/nexus/commit/75c99be26f60bafcbda1a2979577eb083a6814c9))
* **serve:** nexus serve CLI とドキュメントを追加 ([05cb130](https://github.com/yohi/nexus/commit/05cb13042a5c592c50bb3c69bca2df5363015931))
* **server:** 6 ツールの中立定義レジストリを追加 ([383cd33](https://github.com/yohi/nexus/commit/383cd3355871dae1bc3d50dcacec06fffb7f30c5))
* **server:** 6 ツールの中立定義レジストリを追加 ([5e125f8](https://github.com/yohi/nexus/commit/5e125f866846f600d1eb1fa69a9f360873a103c2))
* **server:** HTTP v2 の Origin/Host 検証を追加 ([a2fd164](https://github.com/yohi/nexus/commit/a2fd16479d5bc9581ce5f554fda2aeae805b60f4))
* **server:** HTTP v2 ルーティングとエントリポイントを実装 ([0045835](https://github.com/yohi/nexus/commit/00458353e1c5f0c9cf84e42b17b61ead52d1d345))
* **server:** MCP v2 ハンドラファクトリを追加 ([355f002](https://github.com/yohi/nexus/commit/355f002adf02b0443b432d71fb45e1a33d6c82b7))
* **server:** NexusErrorCode 分類モジュールを追加 ([e5ee93b](https://github.com/yohi/nexus/commit/e5ee93b2bed60c434fb20cbf27617021ddaa533c))
* **server:** SDK v2 ツールアダプタを追加 ([e2ba72c](https://github.com/yohi/nexus/commit/e2ba72cc859fddc232d1c732b1186faa1e3af35d))
* **server:** SDK v2 ツールアダプタを追加 ([589dc61](https://github.com/yohi/nexus/commit/589dc61c0553ec46430dc63c8d098b25c15c7ea5))
* **server:** SDK 中立スキーマ DSL を追加 ([3ec34bb](https://github.com/yohi/nexus/commit/3ec34bb40ef9fc02e93f4165cdacc3361dee40ec))
* **server:** SDK 中立スキーマ DSL を追加 ([a8d24d4](https://github.com/yohi/nexus/commit/a8d24d4506ecbe24de0f9361ac6cb3f4c4334865))
* **storage:** LocalContentStore と get_context 統合を追加 ([1c7b48b](https://github.com/yohi/nexus/commit/1c7b48bcff8ab350ec9241566ce9bfe92c60686a))
* **storage:** LocalContentStore を新設し get_context 系の読み出しを切り替え ([3c3cc86](https://github.com/yohi/nexus/commit/3c3cc86650201fd4be69beff487aa07becb23714))
* **v2:** v2 メジャーリリースの破壊的変更を README に詳細化 ([f05fd11](https://github.com/yohi/nexus/commit/f05fd118a02d8edfb0a6b1da86e4b61876a7eb43))


### Bug Fixes

* **bridge:** SIGTERM時にmanagedセッションを維持 ([b44081b](https://github.com/yohi/nexus/commit/b44081b57543b496739d4092c8b9efe01eb0ddef))
* ContentStore フォールバック経路でも行範囲を適用 ([d4a387d](https://github.com/yohi/nexus/commit/d4a387df783a01b690d50a122eafcd405fd57fb0))
* gitignore更新 ([7043378](https://github.com/yohi/nexus/commit/70433782753ce5bd720df5cc473632f85436fb21))
* gitignore更新 ([4ecdd4c](https://github.com/yohi/nexus/commit/4ecdd4c6b00dfd4bf496f6cd911963e34a319659))
* HTTP v2 のエラー処理とキャンセル伝播を修正 ([d69c40f](https://github.com/yohi/nexus/commit/d69c40ff324ac0204db14d759e30b58df943db07))
* loopback IPv4オクテット範囲を検証 ([6d94b3f](https://github.com/yohi/nexus/commit/6d94b3f78c81667bd01946513f5278e5859192c3))
* MCPツールの範囲読取とキャンセル伝播を修正 ([3fd9296](https://github.com/yohi/nexus/commit/3fd92969731155f38e8383c184ee44f4eab394e1))
* MCPツールの範囲読取とキャンセル伝播を修正 ([b4c2f35](https://github.com/yohi/nexus/commit/b4c2f3532287ec125e25f4026652f60e133e261b))
* serveコマンドのホスト名正規化と二重シャットダウンの防止 ([1492691](https://github.com/yohi/nexus/commit/1492691bb451b13272b63740cd520b79d5e95fa7))
* v1コードの後方互換性を復元 ([c64610f](https://github.com/yohi/nexus/commit/c64610f832b7dbf8ab3d076ab42c7ebbbde5023c))
* v1ランタイムブリッジの終了処理を保証 ([59097d8](https://github.com/yohi/nexus/commit/59097d8e5e62093caf4d418d35974471dc93174a))
* **v2:** MCP v2サーバー互換性を統合 ([9671d5a](https://github.com/yohi/nexus/commit/9671d5a1cfb0a93b25b8d63ad397ea57f9b45525))
* **v2:** MCP v2移行のblockerを解消 ([b863c64](https://github.com/yohi/nexus/commit/b863c64b57600016f5ead552b114b27ccb46cccc))
* **v2:** MCP v2移行のblockerを解消 ([aef39dd](https://github.com/yohi/nexus/commit/aef39ddd70a5b9ec32a7fe8e781387e6c108a52d))
* **v2:** MCP v2移行のblockerを解消 ([11140d8](https://github.com/yohi/nexus/commit/11140d85fdc8b180a88976b4827fb3c0273dc1dd))
* **v2:** MCP v2移行のblockerを解消 ([b600604](https://github.com/yohi/nexus/commit/b600604fe7e297e0cec8d6fbd98893d29575e3a8))
* 初期化失敗時のリソース解放を保証 ([c9f4ec5](https://github.com/yohi/nexus/commit/c9f4ec50fa005426efd43ef8fef21b62ded5e037))
* 引数なしツール呼び出しを許容 ([6b38392](https://github.com/yohi/nexus/commit/6b38392cbdffca5a7ac9927bd10cde20a6926303))

## [1.31.5](https://github.com/yohi/nexus/compare/v1.31.4...v1.31.5) (2026-08-12)


### Bug Fixes

* **deps:** 脆弱性対応のためfast-uri, hono, ip-addressの依存バージョンを更新 ([da912cd](https://github.com/yohi/nexus/commit/da912cd296202ae6237b7d17de5b1bfb4fda9450))
* **embeddings:** openai-compatのbaseUrlでフルURLパス指定をサポート ([380bac0](https://github.com/yohi/nexus/commit/380bac0f574850fdf8cb8fb4288f417ed6a45b81))
* **embeddings:** openai-compatのbaseUrlでフルURLパス指定をサポート ([a5cbb45](https://github.com/yohi/nexus/commit/a5cbb45be41ffd0a4a695c05524e616054a6a77e))
* **embeddings:** openai-compatのhealthCheckがbaseUrlのパスを保持するよう修正 ([19d8edf](https://github.com/yohi/nexus/commit/19d8edf6830c3cad5a23c83c780dfb857e6d2fc2))
* Ollamaロック待機をキャンセル可能にする ([38a7072](https://github.com/yohi/nexus/commit/38a7072d27aeef041713b7ab75b510fec23c8315))

## [1.31.4](https://github.com/yohi/nexus/compare/v1.31.3...v1.31.4) (2026-08-02)


### Bug Fixes

* renameイベントをprocessedFilesに計上し、冗長なtotalFiles代入を削除 ([132071c](https://github.com/yohi/nexus/commit/132071ccb843aa4d70569f11cd41cac0ce325a2d))
* ダッシュボードのIndexing進捗で分母(total)が表示されない問題を修正 ([77f8d21](https://github.com/yohi/nexus/commit/77f8d21b14702b5548f0724e9b8147b9e818e344))
* ダッシュボードのIndexing進捗で分母(total)が表示されない問題を修正 ([313b022](https://github.com/yohi/nexus/commit/313b022c7c6d05892ee1f84f883c9a3997e66266))
* ダッシュボードのIndexing進捗で分母(total)が表示されない問題を修正 ([4132e5f](https://github.com/yohi/nexus/commit/4132e5f2f4bc870514c760a8469f3c3c44101d8b))


### Reverts

* ダッシュボードのIndexing進捗の分母修正を取り消し ([652190f](https://github.com/yohi/nexus/commit/652190fe4cf8d01fe11d67cfc1f1e576e0fcd0bc))

## [1.31.3](https://github.com/yohi/nexus/compare/v1.31.2...v1.31.3) (2026-08-02)


### Bug Fixes

* trackProgress無効時に共有progress状態を汚染しないようcurrentFile/lastError書き込みをゲート ([1539c5c](https://github.com/yohi/nexus/commit/1539c5c4d5378e6d237823d64c79c1ea06f7bc3c))
* 監視イベント処理で進捗カウンタを更新しないようtrackProgressオプションを追加 ([9e91275](https://github.com/yohi/nexus/commit/9e91275b2d5c0bc14b7f536584d2148976066717))
* 監視イベント処理で進捗カウンタを更新しないようtrackProgressオプションを追加 ([ee11866](https://github.com/yohi/nexus/commit/ee11866c0debf17a6e93509705ea9e513c5a4a30))

## [1.31.2](https://github.com/yohi/nexus/compare/v1.31.1...v1.31.2) (2026-08-02)


### Bug Fixes

* OpenAI互換APIのバッチ応答件数不一致時に個別リクエストへフォールバック ([c79c36c](https://github.com/yohi/nexus/commit/c79c36cf5f8644d70227f29bf929b3c2421e22a7))
* OpenAI互換APIのフォールバックにリクエストレベルの同時実行制限を追加 ([80c3772](https://github.com/yohi/nexus/commit/80c3772f247307545c8d4eea211fba0898b02aee))
* OpenAI互換APIの同時実行制限を単一リミッターに統一しフォールバック時の並列超過を防止 ([77fd940](https://github.com/yohi/nexus/commit/77fd9402369b03c52c5e96132a94c24ade133396))
* processEventsの進捗メトリクスで累積処理数とtotalFilesを正しく報告 ([31f6ad1](https://github.com/yohi/nexus/commit/31f6ad154622f73a6ad416b58ce4b03aad50c432))
* インデックス進捗の可視化とOpenAI互換APIのフォールバック改善 ([8f13f91](https://github.com/yohi/nexus/commit/8f13f917c16d223512c2145b074d8ee3a28673d1))
* インデックス進捗の可視化とtotalFilesの誤上書き防止 ([3dae994](https://github.com/yohi/nexus/commit/3dae99421775b224cfb71e43949970f4fce0ae0a))
* インデックス進捗ログをバッチ単位に分離しキャンセル/失敗状態を出力 ([97b0129](https://github.com/yohi/nexus/commit/97b01292a0d8b3bed4ea5e79ba87d4c5dad32f84))
* 進捗カウンタをprocessEvents呼び出し単位でリセットしtotalFiles超過を防止 ([18b8b07](https://github.com/yohi/nexus/commit/18b8b07cafcda3a47257cd914ef9ec0b415f5f3b))

## [1.31.1](https://github.com/yohi/nexus/compare/v1.31.0...v1.31.1) (2026-08-01)


### Bug Fixes

* processEvents の例外時にも indexing 状態をリセットする ([ba3b2f8](https://github.com/yohi/nexus/commit/ba3b2f8bb8e56c9db5e8b69751f711ca59800f05))
* ダッシュボードのIndexing表示でtotalが0になる問題を修正 ([ab65c3f](https://github.com/yohi/nexus/commit/ab65c3f432a626b468415b70250a23764d65d36f))
* ダッシュボードのIndexing表示でtotalが0になる問題を修正 ([4dce37d](https://github.com/yohi/nexus/commit/4dce37da42657d738b9b5cf4ff920ab46a2eafb0))

## [1.31.0](https://github.com/yohi/nexus/compare/v1.30.0...v1.31.0) (2026-08-01)


### Features

* extract shared context-helpers (resolveLineRange, sliceContent) ([b7d7d06](https://github.com/yohi/nexus/commit/b7d7d0676cae4355b2a834bc811740687738a31c))
* get_context に Deferred Loading モードを追加 + ドキュメント整合 ([fe5e02f](https://github.com/yohi/nexus/commit/fe5e02fea8e131a641119e7750f142be817da8e1))
* get_context の Deferred Loading モードを追加 ([14eeb64](https://github.com/yohi/nexus/commit/14eeb64a8139503f82313cbfe6bb80052b053147))
* hybrid_search に includeSnippet オプションを追加 ([8be0d89](https://github.com/yohi/nexus/commit/8be0d8971b36204ac222561fedfb4cd98953d81b))
* hybrid_search のスニペット機能を追加 ([3b20edb](https://github.com/yohi/nexus/commit/3b20edbdd67c579d771132ad9eac895b78864906))
* hybrid_search のスニペット機能を追加 ([ae620bc](https://github.com/yohi/nexus/commit/ae620bc0d26b5f4d42a3b4af2533e06d7af434d4))


### Bug Fixes

* hybrid_searchのメトリクスと中断処理を修正 ([8d51091](https://github.com/yohi/nexus/commit/8d5109178dab52618feb0a53e22168acdad98b95))
* preserve clamped values in get-context Invalid line range message ([dfcd7a3](https://github.com/yohi/nexus/commit/dfcd7a35fa759c8402fdd20fe05257af52c275f9))


### Performance Improvements

* hybrid_search の sanitize 結果をキャッシュして重複呼び出しを回避 ([6b69d91](https://github.com/yohi/nexus/commit/6b69d91141f4d0faa89681737ab41ce5c4df64c5))

## [1.30.0](https://github.com/yohi/nexus/compare/v1.29.1...v1.30.0) (2026-07-29)


### Features

* **config:** デフォルトignorePathsに.agents/、.nexus/、AGENTS.mdを追加 ([94826c6](https://github.com/yohi/nexus/commit/94826c6b56619623c082a11d6dea15f69c3cd268))
* MCP × Agent Skills 役割分離・再設計 ([e2913f0](https://github.com/yohi/nexus/commit/e2913f0dd31cb9208079fd36749fe0fe9963256f))


### Bug Fixes

* デフォルト除外一覧を文書と同期 ([28bcf59](https://github.com/yohi/nexus/commit/28bcf59cf236f17866508bc9d1c0ba9c81b2aeee))
* デフォルト除外一覧を文書と同期 ([0d56bf1](https://github.com/yohi/nexus/commit/0d56bf1454f6a9957f82a52fe4fa343aebce4dd8))

## [1.29.1](https://github.com/yohi/nexus/compare/v1.29.0...v1.29.1) (2026-07-27)


### Bug Fixes

* 本番依存の推移的パッケージをoverridesで安全なバージョンに固定 ([ac1238d](https://github.com/yohi/nexus/commit/ac1238dda8a9df45915e4de64d7d4c73684e962c))
* 配布用plugin.jsonのversionをpackage.jsonと同期させる ([7a359c4](https://github.com/yohi/nexus/commit/7a359c4ae66ece88967286281f43c6658e6833d2))
* 配布用plugin.jsonのversionをpackage.jsonと同期させる ([1f46a3b](https://github.com/yohi/nexus/commit/1f46a3b0f96b20b7ba0e3a499a2f8cffc3f43714))

## [1.29.0](https://github.com/yohi/nexus/compare/v1.28.6...v1.29.0) (2026-07-21)


### Features

* **embedding:** NEXUS_EMBEDDING_HEADERS によるカスタム HTTP ヘッダーサポートを追加 ([e4b12f2](https://github.com/yohi/nexus/commit/e4b12f2837b2ad39107da600e816e38eacdb9262))
* **embedding:** NEXUS_EMBEDDING_HEADERS によるカスタム HTTP ヘッダーサポートを追加 ([1c1eaa9](https://github.com/yohi/nexus/commit/1c1eaa9ca616066f388cdbb779ad1ebec12f8a12))


### Bug Fixes

* **embeddings:** カスタムAuthorizationヘッダーがapiKeyで上書きされる問題を修正 ([8ce867d](https://github.com/yohi/nexus/commit/8ce867db6fa75c5c2ee1ca45be7969e7285037e7))
* **embeddings:** ヘッダー構文検証の追加と小文字正規化マージのサポート ([47d265c](https://github.com/yohi/nexus/commit/47d265cce44007c6acaecc3f1ceaa45193d65ec1))

## [1.28.6](https://github.com/yohi/nexus/compare/v1.28.5...v1.28.6) (2026-07-17)


### Bug Fixes

* plugin marketplace source url ssh ([0031249](https://github.com/yohi/nexus/commit/00312490684ca5e00ef6455242cba3817e6e4aa1))
* リインデックスの自己再入デッドロックを解消 ([9beb1be](https://github.com/yohi/nexus/commit/9beb1be1d401d671df448545b74ef487699f0789))
* 配布版プラグインのセットアップ・インデックス不具合を修正 ([d133470](https://github.com/yohi/nexus/commit/d133470779b3ba87a96215128e037780f217b690))

## [1.28.5](https://github.com/yohi/nexus/compare/v1.28.4...v1.28.5) (2026-07-16)


### Bug Fixes

* プラグインmarketplaceエントリのsource.urlをSSH形式に変更 ([86e40e2](https://github.com/yohi/nexus/commit/86e40e2373881400f22621f08c42fd8cdb8e51f9))

## [1.28.4](https://github.com/yohi/nexus/compare/v1.28.3...v1.28.4) (2026-07-16)


### Bug Fixes

* release-please workflowからレガシーなBitbucket同期ステップを削除 ([44b163b](https://github.com/yohi/nexus/commit/44b163bd3223efa0f4df18c9b4dbf5b0b00af75a))
* release-please workflowからレガシーなBitbucket同期ステップを削除 ([7972ca7](https://github.com/yohi/nexus/commit/7972ca72dc3739c90d3d0aa56f9dab5fc82c41da))

## [1.28.3](https://github.com/yohi/nexus/compare/v1.28.2...v1.28.3) (2026-07-16)


### Bug Fixes

* マーケットプレイスカタログ更新時のレガシーエントリ検証を緩和 ([6d23a30](https://github.com/yohi/nexus/commit/6d23a30df7c3aa959d225bf483554789b16f0bb7))
* マーケットプレイスカタログ更新時のレガシーエントリ検証を緩和 ([6b95356](https://github.com/yohi/nexus/commit/6b95356373f3105a5380f91b07b2e05654838f2c))

## [1.28.2](https://github.com/yohi/nexus/compare/v1.28.1...v1.28.2) (2026-07-16)


### Bug Fixes

* **bin:** CLIエラーハンドリングの未捕捉・型安全性・テスト容易性を改善する ([3e02a41](https://github.com/yohi/nexus/commit/3e02a410a30ad01a2f8d7994cfe3c3ba4d440841))

## [1.28.1](https://github.com/yohi/nexus/compare/v1.28.0...v1.28.1) (2026-07-15)


### Bug Fixes

* HTTP bridge で子プロセスの終了理由が表示されるようにする ([e00c3f9](https://github.com/yohi/nexus/commit/e00c3f9262399df14dfacf336eafbd5659d9edfb))
* HTTP bridge で子プロセスの終了理由が表示されるようにする ([09ed908](https://github.com/yohi/nexus/commit/09ed908a75d18473de48684e4fa62876bc929f08))
* **server:** detached 子プロセスの stdio を完全に切り離し診断を別経路化 ([7ace595](https://github.com/yohi/nexus/commit/7ace595129ebc188e767487cf38174dfe3e157f2))
* **server:** 子プロセスの終了診断を close イベントまで待って取得する ([5d0aeb4](https://github.com/yohi/nexus/commit/5d0aeb485e5a98866561ee556c0f8c2248f2725e))
* **server:** 起動ログ読み取り失敗時に close ハンドラから例外が漏れないようにする ([cb43719](https://github.com/yohi/nexus/commit/cb43719db07705ddd94723cb5ef4c0704ccec1f6))

## [1.28.0](https://github.com/yohi/nexus/compare/v1.27.0...v1.28.0) (2026-07-14)


### Features

* **bin:** http-bridgeにプロジェクト自動発見とDI可能なCLI実行部を追加 ([1c521a0](https://github.com/yohi/nexus/commit/1c521a06033dd177e2df1cfd3079d6ad51cd63f6))
* **server:** descriptor の compare-and-delete 削除を追加 ([fda0c23](https://github.com/yohi/nexus/commit/fda0c23a9594a67a67c7c4462ad297259ac0244f))
* **server:** managed HTTPサーバーの自動発見・起動を行うproject-connectorを追加 ([be516cb](https://github.com/yohi/nexus/commit/be516cb68c32e75d223806e08d3996b58fc4a086))
* Task3（managed HTTP server lifecycle）を実装 ([f0a9cab](https://github.com/yohi/nexus/commit/f0a9cabfd17ad39f26a16a612a022d98ff752429))
* Task3（managed HTTP server lifecycle）を実装 ([ecc3c78](https://github.com/yohi/nexus/commit/ecc3c78eb28b547658391d91dbb0e9e192479e73))
* Task4（http-bridgeのプロジェクト自動接続）を実装 ([ead2550](https://github.com/yohi/nexus/commit/ead2550fe94515270738d8c09a43f00cbaf7262b))
* **utils:** グローバルロック保持エラーを GlobalLockHeldError で識別可能にする ([a6fb897](https://github.com/yohi/nexus/commit/a6fb8970246ee5e30942878d175eee082092b1d1))
* プロジェクトエンドポイントの管理機能および起動時ロックの追加 ([0c23faf](https://github.com/yohi/nexus/commit/0c23faf81d19ada657499fffbbd0c6e984486516))
* プロジェクトエンドポイントの管理機能および起動時ロックの追加 ([8837936](https://github.com/yohi/nexus/commit/883793602de798b9e851eb2c1a7766958dd4d1c6))
* プロジェクトエンドポイントの管理機能および起動時ロックの追加 ([5fa4d5e](https://github.com/yohi/nexus/commit/5fa4d5e20e95a63b96b74329b847e6149bd3bcd6))


### Bug Fixes

* 405 Method Not Allowed レスポンスに Allow ヘッダーを追加 ([0c0ede2](https://github.com/yohi/nexus/commit/0c0ede2e2064adfc5309c54a3a7fb9dc16967558))
* **auto-connector:** managed終了時にプロセスロックを確実に解放 ([e41777d](https://github.com/yohi/nexus/commit/e41777da825977f2b45e03b60a38adbcfeb1f7ad))
* **auto-connector:** managed終了時の所有権を保護 ([c78c998](https://github.com/yohi/nexus/commit/c78c998002d122df3610884d76376cfab9c94442))
* **auto-connector:** managed終了時の所有権を保護 ([680ff2f](https://github.com/yohi/nexus/commit/680ff2f48dda2178e26b9266b4da3f620c1a603e))
* **auto-connector:** 起動時のendpoint検証を強化 ([678b95d](https://github.com/yohi/nexus/commit/678b95d883f46d16509c3eeabf7995d05c1b17ab))
* **bin:** http-bridge から managed server 起動時に .ts エントリを直接 spawn しないよう修正 ([de2db35](https://github.com/yohi/nexus/commit/de2db3540f45f4f879e3902a464b3dec7ee3cf5b))
* **bin:** managed HTTPモードのCLI引数処理と終了処理を修正 ([8454fad](https://github.com/yohi/nexus/commit/8454fad3b8f044627e66be1fa247b58ffc0a6502))
* **http-bridge:** シャットダウン時にterminateSessionを呼び出し、managed serverの即時停止をトリガー ([3506059](https://github.com/yohi/nexus/commit/350605961d49ee5d208d19a61bdc401215ebed79))
* idleShutdownMs=0 の即座シャットダウン、stdio 起動ログ、http-bridge の自己参照防止 ([acd81f5](https://github.com/yohi/nexus/commit/acd81f5bf927c7ac94dcbd5ae6593c74c572a131))
* **managed-http-server:** GET / に対して405を返し、Streamable HTTP SDKのSSEフォールバックを有効化 ([155a5c4](https://github.com/yohi/nexus/commit/155a5c46d1ba8454d4fb4b36daf3b618f3cb3dcd))
* **server,utils:** コードレビュー指摘事項(Issue 1〜4)の修正 ([2d77dc2](https://github.com/yohi/nexus/commit/2d77dc2f359648903ef43ffbfe4b040d845adcbf))
* **server:** connector 失敗時の cleanup health check timeout を pollIntervalMs に短縮し型定義を整理 ([c7b04b5](https://github.com/yohi/nexus/commit/c7b04b5f57e56113a78bfc2149dac6592580e3af))
* **server:** descriptor削除時のTOCTOU競合を軽減 ([3a13f7f](https://github.com/yohi/nexus/commit/3a13f7f8ebca0d3fce847aba5e7ad6f758273f09))
* **server:** endpoint descriptor を同一ファイルハンドルで検証して TOCTOU を軽減 ([4140a88](https://github.com/yohi/nexus/commit/4140a88669e0b8c6df716982b6bb97a920da9482))
* **server:** managed HTTP サーバーの startupGraceMs を有効化し起動猶予タイマーをキャンセル可能にする ([c4d648c](https://github.com/yohi/nexus/commit/c4d648cd10995de4cecff817a0c80f86fa4f2136))
* **server:** managed server の終了処理を runtime.close() 失敗時も確実に完了 ([f057514](https://github.com/yohi/nexus/commit/f0575145c40c67b06cb0316b965947ecf5dfcb6a))
* **server:** managed子プロセスの起動失敗検知とヘルスチェックのタイムアウト制御を追加 ([4ba4847](https://github.com/yohi/nexus/commit/4ba484744bca3210c7448401e10db1b36222099d))
* **server:** StreamableHttpHandler に dispose を追加してリソースリークを解消 ([913b62f](https://github.com/yohi/nexus/commit/913b62fb0d29e4382f066b1c7fe41214cd914d30))
* **server:** ロック取得エラー判別を厳密にし、子プロセス起動を注入値を使うよう修正 ([19a49cc](https://github.com/yohi/nexus/commit/19a49ccca3f3c6f11c311cc6596961f8bc86d9be))
* **server:** 成功パスでのendpoint誤削除を防ぎ、storageDirを重複解決しないよう修正 ([bdc7359](https://github.com/yohi/nexus/commit/bdc7359a6ec5829b99d6a6d5fc24e923bdb66d45))
* stdio MCPサーバーのシャットダウン漏れとテスト構造の修復 ([be7f34d](https://github.com/yohi/nexus/commit/be7f34ded45b7abcd4d68db9b46815816bbd0163))
* terminateSession() の失敗時も transport.close() が呼ばれるよう修正 ([e906423](https://github.com/yohi/nexus/commit/e9064234e7ae44307ac9806e32249ebc43542ca1))
* コードレビュー指摘事項の修正 ([af8515a](https://github.com/yohi/nexus/commit/af8515a2726d408bd7f34fb4d2dbfa3de3127dde))

## [1.27.0](https://github.com/yohi/nexus/compare/v1.26.3...v1.27.0) (2026-07-12)


### Features

* http-bridgeサブコマンドを追加 ([926d02b](https://github.com/yohi/nexus/commit/926d02b7ff183b9caf15d72ff426423e54c24f7b))
* HTTPブリッジのコア処理を追加 ([caa7d44](https://github.com/yohi/nexus/commit/caa7d44fadadc2d1db8f73a3b232f1fb199f2caf))
* nexus http-bridge サブコマンドを追加 ([4c83b5f](https://github.com/yohi/nexus/commit/4c83b5fb2c82f62e0fa2400dc28c101508501e80))


### Bug Fixes

* **http-bridge:** --help の診断出力を stderr へ変更し、--help 時の URL 検証を遅延 ([57901f1](https://github.com/yohi/nexus/commit/57901f1a30a61b36d99d87d2aff74d17ed4f93ad))
* **http-bridge:** 出力ストリームの EPIPE エラーを吸収 ([6bdf93d](https://github.com/yohi/nexus/commit/6bdf93dfc70e8179ace749baa64762e76356e845))
* **nexus:** HTTP bridge 読み込み検証の例外を TypeError に変更 ([dbdae2e](https://github.com/yohi/nexus/commit/dbdae2eb5e8c591a3cc06c14aa70a24e68ea17b7))

## [1.26.3](https://github.com/yohi/nexus/compare/v1.26.2...v1.26.3) (2026-07-10)


### Bug Fixes

* **workflows:** Bitbucketデプロイのcheckout順序を修正し.github-scriptsの削除を防止 ([f2137c4](https://github.com/yohi/nexus/commit/f2137c4d7450460db6306dca4842bb871c10d41a))
* **workflows:** Bitbucketデプロイのcheckout順序を修正し.github-scriptsの削除を防止 ([6e00fca](https://github.com/yohi/nexus/commit/6e00fca8a20779e17e8d80c669817361222a3dc5))

## [1.26.2](https://github.com/yohi/nexus/compare/v1.26.1...v1.26.2) (2026-07-10)


### Bug Fixes

* marketplace-update-entry.mjsのカタログ検証とエラーハンドリングを強化 ([6ad7763](https://github.com/yohi/nexus/commit/6ad7763bdb73feb362c39307ecc64bc16e0a6546))
* update-marketplace-catalog.shでMAX_RETRIESを正整数にバリデーション ([d6f4e1b](https://github.com/yohi/nexus/commit/d6f4e1b969cacecb1e96976fb3006252a8ccae29))
* **workflows:** update-marketplace-entry.ymlのNode.jsバージョンを24に統一 ([3039ceb](https://github.com/yohi/nexus/commit/3039ceba0aa03206fe9f97b877153a685a0b3922))
* **workflows:** リリースタグに新スクリプトが未収録の期間でも動作するよう修正 ([e814964](https://github.com/yohi/nexus/commit/e81496453ed8d059e7e61f6d3021f6018a2173ad))

## [1.26.1](https://github.com/yohi/nexus/compare/v1.26.0...v1.26.1) (2026-07-09)


### Bug Fixes

* Claude Code CLI パッケージ名を修正し、plugin manifest に author を追加 ([8e4193d](https://github.com/yohi/nexus/commit/8e4193ddd69a123d3706eee6a1b76f9518f5a6cd))
* **plugin:** プラグインマニフェストにauthorを追加 ([9bf9f42](https://github.com/yohi/nexus/commit/9bf9f42685463d826fede8ec6583cf3245d3cb70))
* **workflows:** Claude Code CLIのバージョンをstableに固定 ([ed0d955](https://github.com/yohi/nexus/commit/ed0d955eb4bac017a4ed09d8bbba3f9437750730))
* **workflows:** Claude Code CLIのパッケージ名を修正 ([745aa55](https://github.com/yohi/nexus/commit/745aa55e0887fc54b54ec4f7ecb78cfc5569cfbd))

## [1.26.0](https://github.com/yohi/nexus/compare/v1.25.0...v1.26.0) (2026-07-09)


### Features

* Bitbucket配布とMarketplaceカタログ登録を1つのワークフローに統合 ([e3d6e37](https://github.com/yohi/nexus/commit/e3d6e3735d1da414cd2beff6839b2d3c425508ca))
* Bitbucket配布とMarketplaceカタログ登録を1つのワークフローに統合 ([19340c0](https://github.com/yohi/nexus/commit/19340c0ca51d219f0fa48f616f69a8d895ce8b0e))

## [1.25.0](https://github.com/yohi/nexus/compare/v1.24.0...v1.25.0) (2026-07-09)


### Features

* **config:** Config に packageMode(NEXUS_PACKAGE_MODE) を追加 ([e573d83](https://github.com/yohi/nexus/commit/e573d839ab4d43c92d67d6fe162a122b644487b1))
* **config:** NEXUS_PACKAGE_MODEでproviderをbedrockへハードロック (2/3) ([b32a7a0](https://github.com/yohi/nexus/commit/b32a7a0c04367fc43251c0190ac345e81711cb88))
* **embeddings:** AWS Bedrock埋め込みプロバイダを追加 ([e5de90c](https://github.com/yohi/nexus/commit/e5de90ce44bc43b69f025c98cd5ad58e9a7d5645))
* **embeddings:** AWS Bedrock埋め込みプロバイダを追加 (1/3) ([65ca697](https://github.com/yohi/nexus/commit/65ca69773599673929608e7290fbc2de84e84ce4))
* **embeddings:** Bedrockプロバイダをconfig/factoryに配線 ([ad726d7](https://github.com/yohi/nexus/commit/ad726d70c9ad5faff28171a1d62f5f9423753602))
* **embeddings:** packageMode時にproviderをbedrockへハードロック ([ffd4543](https://github.com/yohi/nexus/commit/ffd454316f87abe4d77672019be19f8f8293bb74))
* nexusプラグインをBitbucketへソースミラー配布するworkflowを追加 ([76ce423](https://github.com/yohi/nexus/commit/76ce423e85a1c98219392e0249117745bd06fd7a))
* **observability:** パッケージモード時にaggregator登録をスキップ ([7d32afa](https://github.com/yohi/nexus/commit/7d32afa0ed675b8fe104c8b7990b2f17f16aa11b))
* **observability:** パッケージモード時にaggregator登録をスキップ (3/3) ([bffdae4](https://github.com/yohi/nexus/commit/bffdae44b5f873e02ffe4444dd1e2460d59cb21d))
* パッケージ版配布用ソースミラーstagingスクリプトを追加 ([6678d54](https://github.com/yohi/nexus/commit/6678d54d32ba3cb3d85b17046b432a249ef2c9a8))


### Bug Fixes

* **bitbucket-marketplace:** ASKPASS一時スクリプトを trap EXIT で確実に削除 ([a876ae8](https://github.com/yohi/nexus/commit/a876ae87ecd372cfd63e89c01c1b636c04f3c261))
* **bitbucket-marketplace:** タグ抽出をsed化しスラッシュ入りタグと空結果での中断を修正 ([c6e9d1a](https://github.com/yohi/nexus/commit/c6e9d1a47cbfc0213eda2ccd7e446191e83130a9))
* **embeddings:** Bedrockプロバイダのヘルスチェック・タイムアウト・リトライ挙動を改善 ([e3b2743](https://github.com/yohi/nexus/commit/e3b274394126a04ce06ca2bc93e696c5de8ed977))
* **embeddings:** Bedrockプロバイダのリトライ判定を安全側に修正 ([ccf2489](https://github.com/yohi/nexus/commit/ccf24899748801773ced1eab748443ce8e26a33b))
* **embeddings:** Bedrockヘルスチェック失敗時に原因別の診断メッセージを出力する ([5dc865c](https://github.com/yohi/nexus/commit/5dc865c0f76dd8b990cae0faec6e380fc512e5f3))
* **embeddings:** リトライjitterのMath.random()をcrypto.randomIntに置換 ([44ebdcb](https://github.com/yohi/nexus/commit/44ebdcb4f35e14cd7b4f3b0c06484336361a75c5))
* **workflows:** Bitbucketタグ存在判定を git ls-remote --exit-code で行う ([5103f1c](https://github.com/yohi/nexus/commit/5103f1c8a6a79346a9f64ba0284a88475f30395b))
* **workflows:** Bitbucketデプロイの式展開を安全化しトークン未設定を検知する ([b0a662f](https://github.com/yohi/nexus/commit/b0a662f295f3903783d540b7b2fc31c06154aceb))
* **workflows:** GIT_ASKPASSの一時スクリプトをEXIT時に確実に削除する ([053363f](https://github.com/yohi/nexus/commit/053363fb9740fbb5b607069bb32dd529a1f05169))

## [1.24.0](https://github.com/yohi/nexus/compare/v1.23.1...v1.24.0) (2026-07-07)


### Features

* marketplace.json更新用のワンショットGitHub Actionsワークフローを追加 ([14c4571](https://github.com/yohi/nexus/commit/14c45716258b647a19a86b5d499898c338dba9ae))
* 社内Marketplaceカタログ更新ワークフローの追加とBitbucket認証ガイダンスの修正 ([cfc7797](https://github.com/yohi/nexus/commit/cfc7797fb62e6165457f005b86145fe8b062e135))


### Bug Fixes

* BITBUCKET_MARKETPLACE_TOKEN未設定時のエラーを明確化 ([f7c0c0e](https://github.com/yohi/nexus/commit/f7c0c0e5668820caa25c8211771328d30e28356d))
* workflow inputsのスクリプトインジェクション脆弱性を修正 ([a5f7ae2](https://github.com/yohi/nexus/commit/a5f7ae2b6fa61e1a038e4e061f731532cfdb42b8))

## [1.23.1](https://github.com/yohi/nexus/compare/v1.23.0...v1.23.1) (2026-07-06)


### Bug Fixes

* BitbucketデプロイworkflowでトークンをGIT_ASKPASS経由に変更しURLスキームガードを追加 ([d7c2ab1](https://github.com/yohi/nexus/commit/d7c2ab1ea93ad562b1d3e756f29bbda385279a8a))

## [1.23.0](https://github.com/yohi/nexus/compare/v1.22.0...v1.23.0) (2026-07-03)


### Features

* Bitbucket 社内 Claude Code plugin marketplace PoC ([0312a55](https://github.com/yohi/nexus/commit/0312a55fb4db1dec6eea259489a883385f45dcbd))
* marketplace source repo のテンプレートを追加 ([0bca0ed](https://github.com/yohi/nexus/commit/0bca0edc9df000a4f0a5f67ed91a06e2e17f169d))
* plugin A source repo のテンプレートを追加 ([af9817d](https://github.com/yohi/nexus/commit/af9817dee9a5e765c17e267a6c2ffe91edf1cecd))
* PoC ローカル検証スクリプトを追加 ([95d1b86](https://github.com/yohi/nexus/commit/95d1b8638fbbbf44433d917dc1dfbc82ed88e59e))


### Bug Fixes

* **bitbucket-claude-plugins-marketplace:** main script 判定が相対パス実行で壊れていたのを修正 ([c68d574](https://github.com/yohi/nexus/commit/c68d574c5bcc21e9d4c8e5f594cccb3348e5f517))
* **workflows:** Bitbucket タグの再 push を既存時にスキップ ([faf32af](https://github.com/yohi/nexus/commit/faf32af12d04cb8f6963b13753777649587b02f5))
* **workflows:** GitHub Release がない場合のエラーを明示化 ([67340a7](https://github.com/yohi/nexus/commit/67340a736c575fae02e7678ed90ff56a4820cdf9))


### Reverts

* 混在したコミットを取り消し ([1d2a270](https://github.com/yohi/nexus/commit/1d2a270c87dc1b1ee688125714a553097018d5de))

## [1.22.0](https://github.com/yohi/nexus/compare/v1.21.0...v1.22.0) (2026-06-22)


### Features

* dashboardとaggregatorの個別バイナリを追加し、直接起動に対応 ([3b6b691](https://github.com/yohi/nexus/commit/3b6b69111e629f0adf507e7f82bf2932d2f01c57))
* dashboardとaggregatorの個別バイナリを追加し、直接起動に対応 ([b3804f6](https://github.com/yohi/nexus/commit/b3804f62d92293f5e8bb170197a6d1798d2de303))


### Bug Fixes

* バイナリ名の競合リスク回避と個別バイナリのヘルプ対応 ([2892aaa](https://github.com/yohi/nexus/commit/2892aaa7036e340f71ee2d4a01f49bd1c7ee630b))

## [1.21.0](https://github.com/yohi/nexus/compare/v1.20.1...v1.21.0) (2026-06-22)


### Features

* **observability:** 集約サーバー(aggregator)単体起動コマンドの追加 ([06b9570](https://github.com/yohi/nexus/commit/06b95705c84770b2bd48c11a34d16973145b6b9b))
* **observability:** 集約サーバー(aggregator)単体起動コマンドの追加とドキュメントの整備 ([f17e971](https://github.com/yohi/nexus/commit/f17e97194ab768808d3fc9ecbf20b3f957bf3455))


### Bug Fixes

* **observability:** 集約サーバー起動時のポート解決ロジックとエラーハンドリングの修正 ([c47117b](https://github.com/yohi/nexus/commit/c47117bab41ee0d5b3914a9a93540bd017b7cf84))

## [1.20.1](https://github.com/yohi/nexus/compare/v1.20.0...v1.20.1) (2026-06-22)


### Bug Fixes

* ファイルスキップ時の埋め込みデータのオフセットずれによるクラッシュを修正 ([fe15830](https://github.com/yohi/nexus/commit/fe158303305222f65c2c1ff8367f94494c05f245))
* ファイルスキップ時の埋め込みデータのオフセットずれによるクラッシュを修正 ([adb4f29](https://github.com/yohi/nexus/commit/adb4f2997f04427b56cf366e0f93ff5312e6e277))

## [1.20.0](https://github.com/yohi/nexus/compare/v1.19.0...v1.20.0) (2026-06-21)


### Features

* Enhance observability with MetricsCollector, telemetry, and dashboard updates ([a2c039e](https://github.com/yohi/nexus/commit/a2c039e06fb9993861108e95e61acc2fbca70d18))
* **instrumentation:** add InstrumentedEmbeddingProvider and withToolMetrics wrapper ([ef145a8](https://github.com/yohi/nexus/commit/ef145a8a693f42f4f7a2791cadf0eca64b5b33e0))
* **observability:** CLI integration and Grafana dashboard provisioning ([ccc15ef](https://github.com/yohi/nexus/commit/ccc15ef252b5e41463d82d88418b34dc5f2772b6))
* **observability:** expand MetricsCollector with new constructor, defaultLabels, and app-level hooks ([3059cc4](https://github.com/yohi/nexus/commit/3059cc4e6ca8d090ad2f6b1e2bf6dfe43142a19e))
* **observability:** integrate AggregatorServer with CLI dashboard and add Grafana provisioning ([847edeb](https://github.com/yohi/nexus/commit/847edebebe594baa5556970eaaea52d933f40c08))
* **telemetry-aggregator:** add AggregatorServer, HealthChecker, serializeToPrometheus, and RegistrationClient ([72a06a4](https://github.com/yohi/nexus/commit/72a06a4ba91bab3d5ff5d007835b570eef25b186))


### Bug Fixes

* **config:** aggregatorPortの解決順を修正しprojectNameを設定に追加 ([e60aa47](https://github.com/yohi/nexus/commit/e60aa47da58620d318bc224a98b9d4cab9a69a9a))
* **dashboard:** .nexus.json の読込を一度に統一 ([c3471aa](https://github.com/yohi/nexus/commit/c3471aac2803d73d4031695803eb040c50f15533))
* **dashboard:** aggregatorPort設定の解決順を修正 ([41b1967](https://github.com/yohi/nexus/commit/41b1967e31254a791a650b91f2d28693679d8d8a))
* **dashboard:** aggregatorのString.raw使用を修正 ([bc13610](https://github.com/yohi/nexus/commit/bc13610c10146c91fea7fc4aac51e841a2a970a1))
* **dashboard:** aggregatorの入力検証を強化 ([705cc80](https://github.com/yohi/nexus/commit/705cc8016a3a2438868092044fa520fe7815a619))
* **dashboard:** CLIのパス検証とSonar指摘を解消 ([fdb0fab](https://github.com/yohi/nexus/commit/fdb0fabf03bf98364be01aa3bb4b1bf0012f4023))
* **dashboard:** CLIパス検証を強化しSonarCloudセキュリティ指摘に対応 ([a983bd8](https://github.com/yohi/nexus/commit/a983bd8a4625934867881b5a9272503e3181c977))
* **dashboard:** CodeRabbit指摘のバグ修正 ([3cc551a](https://github.com/yohi/nexus/commit/3cc551ad6eabf75883c0492e3b58a20fcc7bb8f1))
* **dashboard:** path.relativeを用いた境界チェックを追加し、SonarCloud S8707の誤検知を解決 ([d476009](https://github.com/yohi/nexus/commit/d476009174d36a6f75dca49e61831832bbf6076d))
* **dashboard:** projectRoot入力に許可文字検証を追加 ([2349207](https://github.com/yohi/nexus/commit/234920726aa76a87936435693cbf774002089a13))
* **dashboard:** projectRoot入力の検証順序を調整 ([788334c](https://github.com/yohi/nexus/commit/788334c6466ae6a2fbc26ee2183e088063a420ed))
* **dashboard:** projectRoot検証のcanonicalize順序を修正 ([e7025a6](https://github.com/yohi/nexus/commit/e7025a657a8efb65465a673533cef0fd33966aad))
* **dashboard:** SonarCloudのS8707警告を解決するため、statチェック前にプロジェクトルートパスを検証するように修正 ([bb6a346](https://github.com/yohi/nexus/commit/bb6a3464d17bd00d53bee40031aea69da670ac6d))
* **dashboard:** SonarCloudのパストラバーサル警告とreverse()警告を修正 ([c86b6a9](https://github.com/yohi/nexus/commit/c86b6a9916e515044e0d8ae6d1ad6c04bbd20a7a))
* **dashboard:** Sonarの型指摘と入力検証を調整 ([e4e5444](https://github.com/yohi/nexus/commit/e4e5444c79d5181d2379e77d7428e267d9b8c10c))
* **dashboard:** Windowsパス形式のstorage rootを許可 ([87bbc2c](https://github.com/yohi/nexus/commit/87bbc2c496cd4bf468ed876b42cea301e6830467))
* **metrics:** search results histogram名を修正 ([2cb09fa](https://github.com/yohi/nexus/commit/2cb09facae17c87d8fcfd2e50d5131240d2c2bc2))
* **metrics:** メトリクス名を統一しpidラベルを追加 ([f86bcb8](https://github.com/yohi/nexus/commit/f86bcb819703ebbe9bbd7896a34b444b7141d981))
* **observability:** registration失敗レスポンスを検知 ([a5f8486](https://github.com/yohi/nexus/commit/a5f84860e1955ebf5c8924da9a3f8c5ffea51c18))
* **security:** address SonarCloud hotspots - replace Math.random with crypto, fix secret expansion in workflow, mitigate regex DoS ([3a5851b](https://github.com/yohi/nexus/commit/3a5851bc40fa8a77fd86ef3ed178c0a270c99065))
* **server:** aggregatorPort のデフォルト値とテストを追加 ([e4b43cd](https://github.com/yohi/nexus/commit/e4b43cd9e72d61222eb9af955baa49d20b9c26ab))
* **server:** telemetry登録の既定値を設計に合わせる ([2b2ab0d](https://github.com/yohi/nexus/commit/2b2ab0d616729d805cc337f4f35501500342fea0))
* **server:** telemetry登録を明示設定時のみ有効化 ([fecd14d](https://github.com/yohi/nexus/commit/fecd14d6fb32ab6ff55459c6d913a26094c2d4a4))
* **sonarcloud:** 複数のセキュリティ・品質指摘に対応 ([affd2fb](https://github.com/yohi/nexus/commit/affd2fba046468e0ef35d26c404a3f6cceea9f0d))
* telemetry aggregator設定とメトリクスの整合性修正 ([25ab74f](https://github.com/yohi/nexus/commit/25ab74f001549b5dff4e3be6b46e8e34846c3ce0))

## [1.19.0](https://github.com/yohi/nexus/compare/v1.18.0...v1.19.0) (2026-06-19)


### Features

* **config:** Ollamaスレッド数設定を追加 ([602b914](https://github.com/yohi/nexus/commit/602b9148f7e43d4dcd59ccd292a685abaab91ac4))
* **config:** Ollamaスレッド数設定を追加 ([ccf4b27](https://github.com/yohi/nexus/commit/ccf4b27156f8548528f8b7c6259b85659abcd108))
* **embeddings:** Ollama embed payloadにnum_threadを追加 ([6aeca20](https://github.com/yohi/nexus/commit/6aeca209c1988a512f136854e736aea317bd039e))


### Bug Fixes

* **docs:** /metrics 集約アルゴリズムで Promise.all を Promise.allSettled に修正 ([c754f77](https://github.com/yohi/nexus/commit/c754f7768f7e22fbbea6f184b5a9fda640b5df3b))

## [1.18.0](https://github.com/yohi/nexus/compare/v1.17.0...v1.18.0) (2026-06-18)


### Features

* add global lock for Ollama to prevent cross-process CPU contention ([7af2228](https://github.com/yohi/nexus/commit/7af22280f95ec7251dada1a753011bfdb10cf67e))
* cross-process locking for CPU contention mitigation ([c974f24](https://github.com/yohi/nexus/commit/c974f24abb8413871dee56162bde3e0d73d466d0))
* enforce single-instance per project via file lock ([2626da7](https://github.com/yohi/nexus/commit/2626da761c56d84a7a2ce32b46fb38a176dbd478))


### Bug Fixes

* address CodeRabbit review findings on lock handling ([6a8bd04](https://github.com/yohi/nexus/commit/6a8bd04efcc97946b4b5fbc7b75bdc2e4269a58b))
* **lock:** add input validation and enable retries with short intervals ([af778d7](https://github.com/yohi/nexus/commit/af778d770059a9cf16237c908c9ae311c19282a0))
* **lock:** adjust stale timeouts and fix concurrency with global lock ([46ed230](https://github.com/yohi/nexus/commit/46ed230b5928da803a8aa935f02e40bc0c91242c))

## [1.17.0](https://github.com/yohi/nexus/compare/v1.16.0...v1.17.0) (2026-06-18)


### Features

* EmbeddingCacheEntry型定義とIMetadataStoreにキャッシュ永続化メソッドを追加 ([5ae8bd1](https://github.com/yohi/nexus/commit/5ae8bd1de026f261c6353405acae86833282fd59))
* IndexPipelineにL1+L2階層Embeddingキャッシュを統合 ([aede8c5](https://github.com/yohi/nexus/commit/aede8c5873e4f16c01842945d44e274b5123e2e1))
* SQLiteにEmbeddingキャッシュテーブルを追加しCRUD操作を実装 ([8159136](https://github.com/yohi/nexus/commit/8159136017684c6144a5e2d4744bc91675da24ec))
* チャンクハッシュをxxhashに変更し固定行チャンキングの分割処理を最適化 ([4bcdc8b](https://github.com/yohi/nexus/commit/4bcdc8b0b51d58cc247a9e898de067bd57abacc8))


### Bug Fixes

* Codacy指摘への対応 — JSONパースハンドリング、non-null assertion除去、charCodeAt使用 ([15ee126](https://github.com/yohi/nexus/commit/15ee1267e14e82025ee3392400c8b47108f13ea8))
* DLQ対象をキャッシュミスファイルのみに限定しL1キャッシュevictionを最適化、pruneEmbeddingsをパラメータ化 ([d910b11](https://github.com/yohi/nexus/commit/d910b11aadabf594db8ef7356387619f4462d843))
* EmbeddingキャッシュのJSONパースエラーハンドリングとcreated_at上書き問題を修正 ([472ff67](https://github.com/yohi/nexus/commit/472ff670f9a36603f8626d4dd8db6a977f464c8f))
* **indexer:** 埋め込みエラー時もキャッシュされたエンベディングを保持するよう修正 ([e8ae453](https://github.com/yohi/nexus/commit/e8ae4530aa08c95ca0795bf9d598f147e6433166))
* SQLiteバインド変数上限対策とEmbeddingキャッシュのTTLクリーンアップを追加 ([7cf040a](https://github.com/yohi/nexus/commit/7cf040a29b8d8e9ae59e548340f42e90953e8db4))
* ダッシュボードCLIのmain()をexportしnexus.tsの型安全なdynamic importに対応 ([460be40](https://github.com/yohi/nexus/commit/460be40e8167e63c50dbee60c33e8719015ccf44))
* ダッシュボードmain未定義時のエラー処理とテストのdescribeスコープ修正 ([4e1a9c2](https://github.com/yohi/nexus/commit/4e1a9c295947b2dd7dbf6a1a1e1042d4b0b8a126))


### Performance Improvements

* チャンクハッシュのxxhash化、チャンキング最適化、Embeddingキャッシュ永続化 ([78a2063](https://github.com/yohi/nexus/commit/78a20638a4cf396a7c2a4d5387901793c714574c))

## [1.16.0](https://github.com/yohi/nexus/compare/v1.15.3...v1.16.0) (2026-06-17)


### Features

* index作成中の進捗状況をダッシュボードにリアルタイム表示する機能を追加し、モデルをall-minilmに切り替え ([d9730c6](https://github.com/yohi/nexus/commit/d9730c662dfffd7b352434c3a644a5fb2169243e))
* index作成中の進捗状況をダッシュボードにリアルタイム表示する機能を追加し、モデルをall-minilmに切り替え ([05e66f1](https://github.com/yohi/nexus/commit/05e66f139bc71b826d416ad0b6d3a3c12ac9c703))


### Bug Fixes

* **dashboard,indexer:** インポート時のブロック回避とリネーム時の進捗率計算の修正 ([b0fea4d](https://github.com/yohi/nexus/commit/b0fea4db8bb1ec2eeb1c6f4312f86f87985896f6))
* **dashboard:** Codacyの非リテラル引数警告に対処するためisMainModuleの判定を簡略化 ([96ca9ea](https://github.com/yohi/nexus/commit/96ca9ea468ec7592cad4817aff1ae09ab7b5af2b))
* **dashboard:** portおよびinterval引数に数字以外の文字が含まれている場合のバリデーションを追加 ([77d21df](https://github.com/yohi/nexus/commit/77d21dfeca4092d72ae86a94165ccc63cd45a81a))

## [1.15.3](https://github.com/yohi/nexus/compare/v1.15.2...v1.15.3) (2026-06-17)


### Bug Fixes

* ダッシュボードに必要な react と ink の依存関係を追加 ([2914d0d](https://github.com/yohi/nexus/commit/2914d0d5fe5d47bd309d289f6c99d0737991b9d9))
* ダッシュボードに必要な react と ink の依存関係を追加 ([440db00](https://github.com/yohi/nexus/commit/440db005563daec684c6629295f995264f49bc05))
* ライセンスチェッカーで OR 結合された複合ライセンスをサポート ([3fc0922](https://github.com/yohi/nexus/commit/3fc0922b15434721bf3e7b58deed58f8b96f8f6c))
* 不要npmrc削除 ([066733c](https://github.com/yohi/nexus/commit/066733cbb0b9d7e4723aec912f468c65780fcb3e))

## [1.15.2](https://github.com/yohi/nexus/compare/v1.15.1...v1.15.2) (2026-06-17)


### Bug Fixes

* ダッシュボードCLIのインポートエラーとbin指定の修正 ([f7e70c5](https://github.com/yohi/nexus/commit/f7e70c5927a01badc467263a71733bc3f4723ce0))
* ダッシュボードCLIのインポートエラーとbin指定の修正 ([dc26f5d](https://github.com/yohi/nexus/commit/dc26f5d18301e436daef8efffbb724730ec9e40f))

## [1.15.1](https://github.com/yohi/nexus/compare/v1.15.0...v1.15.1) (2026-06-17)


### Bug Fixes

* **dashboard:** metrics.port未検出時のフォールバックポート9464を廃止 ([082af19](https://github.com/yohi/nexus/commit/082af190712bc0c0c6b229703741bde46488c31e))
* **dashboard:** metrics.port未検出時のフォールバックポート9464を廃止 ([f3af409](https://github.com/yohi/nexus/commit/f3af409c5e9b49eee18117ccf2f2bbc96aae486b))

## [1.15.0](https://github.com/yohi/nexus/compare/v1.14.1...v1.15.0) (2026-06-17)


### Features

* Config に metricsPort オプションを追加 ([d5b3f71](https://github.com/yohi/nexus/commit/d5b3f71a2925dad4cd1c633061e6f17f1be52d58))
* チャンクレベルのEmbeddingキャッシュをIndexPipelineに追加 ([87545f3](https://github.com/yohi/nexus/commit/87545f3d61c947f4a939e249bdbcdaa02534db82))
* メトリクスポートの自動割り当てとダッシュボード自動接続 ([0d3e2b8](https://github.com/yohi/nexus/commit/0d3e2b87be9ad1c24748659298de82bec6794de2))


### Bug Fixes

* dashboardコマンドのモジュール解決パスを修正 ([f7c9901](https://github.com/yohi/nexus/commit/f7c9901ffd2e8242ac664c01460dfbbb5f2bfea4))
* dashboardコマンドのモジュール解決パスを修正 ([90142c6](https://github.com/yohi/nexus/commit/90142c619259c08fb1c5df442e2ba682f2afc6c9))
* Improve embedding batch size and add caching to IndexPipeline ([d1bbe2f](https://github.com/yohi/nexus/commit/d1bbe2fc208d9a71c703a6d7688b966662369051))
* パス解決の修正、ポートのバリデーション強化、およびポートファイルのクリーンアップ処理の追加 ([36d5e42](https://github.com/yohi/nexus/commit/36d5e4238c6f96b2a0678e5a70759bba968eb570))


### Performance Improvements

* デフォルトembeddingバッチサイズを4から32に変更 ([d8c0be6](https://github.com/yohi/nexus/commit/d8c0be6e78a593dcfd4957fe3d272ace7cfee89b))

## [1.14.1](https://github.com/yohi/nexus/compare/v1.14.0...v1.14.1) (2026-06-17)


### Bug Fixes

* CI環境でのdashboardビルド失敗を修正 ([3fd19f0](https://github.com/yohi/nexus/commit/3fd19f065d58ee03d64496eeb77b665cf8e22ab2))
* グローバルインストール時のdashboardコマンド起動エラーを修正 ([4ffbe7b](https://github.com/yohi/nexus/commit/4ffbe7ba29367752d4040a9dd0fbf05ad9224520))
* グローバルインストール時のdashboardコマンド起動エラーを修正 ([9806ad8](https://github.com/yohi/nexus/commit/9806ad82d4a904a9809907f0a387e2b6cf064d2d))

## [1.14.0](https://github.com/yohi/nexus/compare/v1.13.2...v1.14.0) (2026-06-17)


### Features

* Factory に並列パイプライン設定を配線 ([ef20d01](https://github.com/yohi/nexus/commit/ef20d01d658176bd60ca639f785afa0a49a7246c))
* processEvents を 3 ステージ並列パイプラインに再構成 ([c37ce97](https://github.com/yohi/nexus/commit/c37ce9743db785b9ae879fa3c4b07c48bfe6c998))
* ウィンドウ型パイプライン用の設定型を追加 ([6f2c9e9](https://github.com/yohi/nexus/commit/6f2c9e948c5ef4c008e6e4e2f15cc81ee9090202))
* ウィンドウ型並列パイプラインで reindex 最適化 ([3044536](https://github.com/yohi/nexus/commit/30445369209c129f6ff35183ce3cc1f1f688ce05))


### Bug Fixes

* embedBatchWindowSize のゼロ/負数ガードと embed() 件数不一致チェックを追加 ([42a4313](https://github.com/yohi/nexus/commit/42a4313acbda9c386aaf2236ab5cb251b4f4dd8e))
* 本番依存パッケージの脆弱性を解消 (hono/ws/qs) ([14b15f6](https://github.com/yohi/nexus/commit/14b15f68dbd60d06910392805041fa80f06eaa29))
* 本番依存パッケージの脆弱性を解消 (hono/ws/qs) ([9197f1a](https://github.com/yohi/nexus/commit/9197f1a49ebb34c5d4e9f5621835da3b286de56c)), closes [#119](https://github.com/yohi/nexus/issues/119)

## [1.13.2](https://github.com/yohi/nexus/compare/v1.13.1...v1.13.2) (2026-06-16)


### Bug Fixes

* **chunker:** 長大行のchar-split時の行番号二重加算バグを修正 ([18f054f](https://github.com/yohi/nexus/commit/18f054f68896b9f623bd54fc46f39a16e8718554))
* **config:** maxChunkChars をデフォルト設定に追加し Chunker へ注入 ([11fbcf1](https://github.com/yohi/nexus/commit/11fbcf112a1bf3c122553918693e553f71b717af))
* **embeddings:** Ollama HTTP 400 を非リトライに分類し truncate:true を明示送信 ([5b6da99](https://github.com/yohi/nexus/commit/5b6da99745eeb93a07b6502c713ebe09dd52f2a8))
* **indexer:** チャンクサイズ上限(maxChunkChars)を導入し巨大チャンクを行単位で分割 ([3f9ae2e](https://github.com/yohi/nexus/commit/3f9ae2e930fdfd199f6963742ba46443800a288b))
* Ollama 巨大チャンクによる CPU 高負荷を多層防御で修正 ([b0505f6](https://github.com/yohi/nexus/commit/b0505f6cb096dfebc159b720b90a9c78c10ab16d))

## [1.13.1](https://github.com/yohi/nexus/compare/v1.13.0...v1.13.1) (2026-06-15)


### Bug Fixes

* handle ENOSPC as non-fatal and improve startup error diagnosis ([936a1ca](https://github.com/yohi/nexus/commit/936a1ca85979edc941a1bbc2aab7993e36ecc2c7))
* handle ENOSPC as non-fatal and improve startup error diagnosis ([852e0ed](https://github.com/yohi/nexus/commit/852e0ed951fba5e16fb542368b89926bc87b96c1))

## [1.13.0](https://github.com/yohi/nexus/compare/v1.12.0...v1.13.0) (2026-06-15)


### Features

* add detailed error diagnosis on startup failure ([4c71b3a](https://github.com/yohi/nexus/commit/4c71b3a96f05a3a5a810a24f3aefc74cbf771c4f))
* Claudeプラグイン用のマニフェストとセットアップスクリプトを追加 ([16f023c](https://github.com/yohi/nexus/commit/16f023c50e95b51c65891463c044e8eb24c90f91))


### Bug Fixes

* ensure storage directory exists before acquiring process lock ([b080267](https://github.com/yohi/nexus/commit/b08026726d5fcc73cfb28cd96ecce4ff2939d231))
* resolve documentation inconsistencies, build dependencies, and error handling safety ([e9f4344](https://github.com/yohi/nexus/commit/e9f4344e68f0666674cc9b90192933fbf7b50c38))

## [1.12.0](https://github.com/yohi/nexus/compare/v1.11.0...v1.12.0) (2026-06-15)


### Features

* Bitbucket同期のワークフローをrelease.ymlに統合し、独立したファイルを削除 ([abebf5c](https://github.com/yohi/nexus/commit/abebf5c3ec5204edb84fd7d822b6b402dd15fda2))
* Bitbucket同期のワークフローをrelease.ymlに統合し、独立したファイルを削除 ([ddb764f](https://github.com/yohi/nexus/commit/ddb764fbd5e6cd02e1860be56990fdfcfd1cbc77))


### Bug Fixes

* Bitbucket同期に必要なrsyncとjqのインストールステップを追加 ([c6e06ca](https://github.com/yohi/nexus/commit/c6e06ca7aadde42512574db7edb81ab253d03a5c))

## [1.11.0](https://github.com/yohi/nexus/compare/v1.10.0...v1.11.0) (2026-06-15)


### Features

* Bitbucketのプライベートマーケットプレイス同期用のGitHub Actionsを追加 ([0734b25](https://github.com/yohi/nexus/commit/0734b250b97b4e4262d1bb5f2e29116feccd7dc7))
* Bitbucketのプライベートマーケットプレイス同期用のGitHub Actionsを追加 ([027b826](https://github.com/yohi/nexus/commit/027b826da311b0c1c9bd4601afd172b460fa094b))
* **indexer:** 秘匿/lock/巨大ファイルの誤索引を防ぐ既定ガードを追加 ([761303b](https://github.com/yohi/nexus/commit/761303b2289f84668c6925f4b13199bdc6091864))


### Bug Fixes

* **indexer:** codacyによる非リテラルfs警告の抑制コメントを追加 ([1d40cde](https://github.com/yohi/nexus/commit/1d40cdedec285fc7884e1f7824988d12a02dd7f3))
* **indexer:** statの別名インポートによるセキュリティ警告の回避とLintエラーの解消 ([50f6aef](https://github.com/yohi/nexus/commit/50f6aefff31909dbfca45e30fa455582ba984a7e))
* コミットSHA取得処理とプッシュ先ブランチ指定のバグを修正 ([947d77c](https://github.com/yohi/nexus/commit/947d77c3c85605e3d1ae649cb42aeed37b9d81e7))


### Performance Improvements

* **indexer:** 再処理時に取得済みのfileStat.sizeを再利用するように最適化 ([a2c03e1](https://github.com/yohi/nexus/commit/a2c03e1a31ab3c66bb11f41c4710db062a9b4bd3))

## [1.10.0](https://github.com/yohi/nexus/compare/v1.9.1...v1.10.0) (2026-06-10)


### Features

* nexus-commit連携のためREST API /api/search エンドポイントを追加 ([b684a24](https://github.com/yohi/nexus/commit/b684a24daf903ba273bc86cde38ae03ed87d29de))
* **nexus:** nexus-commit連携のためREST API /api/search エンドポイントを追加 ([1de667c](https://github.com/yohi/nexus/commit/1de667c5da7a826481c64bfcb0bfe4e3b73975d6))


### Bug Fixes

* **server:** Codacyの指摘対応およびリンターエラーの解消 ([7fc37af](https://github.com/yohi/nexus/commit/7fc37af55603c271b0ae90fee368e558850b2cb8))
* **server:** lintエラー（unsafe-assignment/unsafe-return）の修正 ([f3e341b](https://github.com/yohi/nexus/commit/f3e341b2a6c338dd84430df17b46191430dafa65))
* 空のファイルパターンの無視、BigIntのシリアライズ対応、およびエラーサニタイズ順序の修正 ([a6a6742](https://github.com/yohi/nexus/commit/a6a674272fbcf59c5cc66964b8684b5ca2bb66cc))

## [1.9.1](https://github.com/yohi/nexus/compare/v1.9.0...v1.9.1) (2026-06-09)


### Bug Fixes

* trigger release v2 ([6f23d44](https://github.com/yohi/nexus/commit/6f23d44178a5bba616b5b51dd9b756052900b6e9))
* trigger release workflow with content change ([a9fb607](https://github.com/yohi/nexus/commit/a9fb607678e88fc3a29a791df1bac3ec923426f2))

## [1.9.0](https://github.com/yohi/nexus/compare/v1.8.0...v1.9.0) (2026-06-06)


### Features

* **cli:** CLIに--reindexオプションを追加しデフォルトのEmbedding設定を調整 ([a39f81f](https://github.com/yohi/nexus/commit/a39f81fcf6edbdbb4d2fa54f6aaa0f07a00cff45))
* **cli:** CLIに--reindexオプションを追加しデフォルトのEmbedding設定を調整 ([8d88429](https://github.com/yohi/nexus/commit/8d88429ede0c390753422b1d965a8858acca91f2))


### Bug Fixes

* **cli:** reindex時のクリーンアップ処理のスキップバグ修正と--full警告の追加 ([8a00858](https://github.com/yohi/nexus/commit/8a00858702b3359558c74f99c60286b874d52205))

## [1.8.0](https://github.com/yohi/nexus/compare/v1.7.4...v1.8.0) (2026-06-05)


### Features

* **dlq:** add recovery attempt cap with abandoned counter ([5d72831](https://github.com/yohi/nexus/commit/5d72831500fc5a1c43a495b41c4b90b7e39b9c47))
* **dlq:** add recoveryAttempts field with idempotent schema migration ([6b6632b](https://github.com/yohi/nexus/commit/6b6632ba43f701deded4716fb52e4076847e1ec8))
* **server:** add PID-file process lock for single-instance guarantee ([7f3b283](https://github.com/yohi/nexus/commit/7f3b283a91eb32202fb157039b8896b6c6779045))
* **server:** wire process lock into nexus startup/shutdown + docs ([3b86695](https://github.com/yohi/nexus/commit/3b86695f598c9361d30ccdcf69de31d104733a65))


### Bug Fixes

* **pipeline:** remove redundant outer retry loop ([4658ff2](https://github.com/yohi/nexus/commit/4658ff21a4c33de0dc0daf08d8baa2bcb4e29f26))
* retry/DLQ/lock resilience improvements ([7c85276](https://github.com/yohi/nexus/commit/7c85276a8ad3b2e85c9ccf18f4b7ac76151101d1))
* コードレビュー指摘事項への対応 ([3602fcd](https://github.com/yohi/nexus/commit/3602fcd9523b5665237c006b8cadc05400c961b9))

## [1.7.4](https://github.com/yohi/nexus/compare/v1.7.3...v1.7.4) (2026-05-25)


### Bug Fixes

* **server:** resolve lint errors by replacing any with unknown cast ([0419571](https://github.com/yohi/nexus/commit/04195716986df7e7d9e85030f6a75747b85dad7d))
* **transport:** セッション管理の初期化と破棄の修正およびストレステストのタイムアウト緩和 ([854815f](https://github.com/yohi/nexus/commit/854815f47efd1e058bd9af36271ddbb09bd4ea48))
* **transport:** セッション管理の初期化と破棄の修正およびストレステストのタイムアウト緩和 ([35223e0](https://github.com/yohi/nexus/commit/35223e07cbed970ea54cf694fb8c7ec9419e339e))

## [1.7.3](https://github.com/yohi/nexus/compare/v1.7.2...v1.7.3) (2026-05-25)


### Bug Fixes

* TypeScriptをdependenciesに移動し、ランタイムエラーを修正 ([71c26a2](https://github.com/yohi/nexus/commit/71c26a29f56950e1001aea276505497a01944bef))
* TypeScriptをdependenciesに移動し、ランタイムエラーを修正 ([9a604af](https://github.com/yohi/nexus/commit/9a604afc71a2d0e241612c7f6263f320c8e5b535))

## [1.7.2](https://github.com/yohi/nexus/compare/v1.7.1...v1.7.2) (2026-05-25)


### Bug Fixes

* MCP connection closed error と CI タイムアウトの対策 ([855d932](https://github.com/yohi/nexus/commit/855d932bc4f1b7ae4468d12a25d77d8a5d19668c))
* MCP connection closed error と CI タイムアウトの対策 ([d36b793](https://github.com/yohi/nexus/commit/d36b793760645106b9b8d4b8cfe578fd946b5706))
* **server:** MCPサーバーの初期化失敗時にエラーを伝播させるよう修正 ([9a830c4](https://github.com/yohi/nexus/commit/9a830c42cdbc429488dc0cf7aa02b482976d4a93))
* コードレビュー指摘対応（初期化競合・再試行） ([dc3faf5](https://github.com/yohi/nexus/commit/dc3faf59d90018ce3d53d7ef47c758fd6f48e1e9))

## [1.7.1](https://github.com/yohi/nexus/compare/v1.7.0...v1.7.1) (2026-05-25)


### Bug Fixes

* add execution permissions to binary and expand bin field ([68f697f](https://github.com/yohi/nexus/commit/68f697f612da2959a7f85d935c7ac47cacecebec))
* binary execution and bin field resolution ([30b8a9d](https://github.com/yohi/nexus/commit/30b8a9df2dbc6fbfa7f5d571d7a0fc5e096fe12e))

## [1.7.0](https://github.com/yohi/nexus/compare/v1.6.2...v1.7.0) (2026-05-13)


### Features

* Node.js v26の互換性対応 (better-sqlite3の更新) ([526d1ed](https://github.com/yohi/nexus/commit/526d1ed407bcf5bac631c6646ff1c1bf68248a14))
* Node.js v26の互換性対応 (better-sqlite3の更新) ([010a1ed](https://github.com/yohi/nexus/commit/010a1ede7cdb0e35901e957e3368a4e3b06e13c9))


### Bug Fixes

* セキュリティ脆弱性の修正 (npm audit fix) ([18e0924](https://github.com/yohi/nexus/commit/18e0924c9d993ff0f76ced38339f5cc7cc4952ee))

## [1.6.2](https://github.com/yohi/nexus/compare/v1.6.1...v1.6.2) (2026-05-01)


### Bug Fixes

* publish時にローカルの.npmrcによる認証エラ—を回避 ([af7f256](https://github.com/yohi/nexus/commit/af7f256e0b2b1e2006fc52e35ee61a7c169c214b))

## [1.6.1](https://github.com/yohi/nexus/compare/v1.6.0...v1.6.1) (2026-05-01)


### Bug Fixes

* GitHub Packages公開用のrepositoryフィールドを追加 ([d6fb029](https://github.com/yohi/nexus/commit/d6fb029c4eadf9b513a846935a0f03dba9a40aff))

## [1.6.0](https://github.com/yohi/nexus/compare/v1.5.0...v1.6.0) (2026-04-23)


### Features

* **doctor:** 推奨無視パスを拡充しinotifyチェックを改善 ([8c3a329](https://github.com/yohi/nexus/commit/8c3a329e968f2ccfff97d74d635143b1f635b067))
* **watcher:** ENOSPC 関連の lint 設定を調整 ([8a0308e](https://github.com/yohi/nexus/commit/8a0308e0edfc6f9c4cb07e587c51c2ca29325820))
* watcherのENOSPCエラー対策と診断ツール(doctor)の追加 ([a0a798a](https://github.com/yohi/nexus/commit/a0a798a33b321d77fea4e06b4811135b38447e3b))


### Bug Fixes

* **indexer/watcher:** ウォッチャーのクローズエラーハンドリングを改善 ([68bbbde](https://github.com/yohi/nexus/commit/68bbbde58cb6b58f83c1698d7d3cd8ababece0d8))
* **watcher:** ignoreパターン展開とENOSPCエラー処理を改善 ([3858842](https://github.com/yohi/nexus/commit/385884249fbdd9fe10e94658fac0f4c9689d80c7))

## [1.5.0](https://github.com/yohi/nexus/compare/v1.4.1...v1.5.0) (2026-04-23)


### Features

* **dashboard:** CLIの引数バリデーション追加とDLQメトリクス集計ロジック改善 ([958bc4c](https://github.com/yohi/nexus/commit/958bc4c009430696e8c8251b5d8a49488e94dea4))
* **dashboard:** TUI ダッシュボードパッケージを追加 ([cfe153b](https://github.com/yohi/nexus/commit/cfe153b5962e2976211d9418caf5ec208b5e7bf2))
* **dashboard:** ダッシュボード機能の仕様更新、メトリクス収集とTUI連携を詳述 ([86edfb9](https://github.com/yohi/nexus/commit/86edfb9f74e887fbd602a21963dffd4e2f3508fc))
* **dashboard:** メトリクスサーバーの堅牢性改善とクリーンアップ、exports設定追加 ([b9b634f](https://github.com/yohi/nexus/commit/b9b634f8afc08d8022da732c76e490e2d2a5ca46))
* **indexer:** Merkle Tree のキャッシュとファイル操作の改善 ([d4d7025](https://github.com/yohi/nexus/commit/d4d7025e91541ff8d7e7cb618d1ce01456d4b921))
* **indexer:** MerkleTreeのディレクトリ操作改善とVectorStore更新の最適化 ([e4f8712](https://github.com/yohi/nexus/commit/e4f8712be946827642eca6689d9bb30214158805))
* **indexer:** キューのメトリクス通知に名前を追加し、安全性を向上 ([2aa6b8f](https://github.com/yohi/nexus/commit/2aa6b8f449f18cb935c884d11c5b2f7160b7b63b))
* **observability:** DeadLetterQueue に metricsHooks コールバックを注入 ([262bc2b](https://github.com/yohi/nexus/commit/262bc2bf3f65bda5e2fa636029b1764cac266009))
* **observability:** EventQueue に metricsHooks コールバックを注入 ([6832d9a](https://github.com/yohi/nexus/commit/6832d9a3a4f60e0d6f125340f3554c1eeb59274f))
* **observability:** IndexPipeline に metricsHooks コールバックを注入 ([6ea00f3](https://github.com/yohi/nexus/commit/6ea00f328f76b96b34c6d97f52a6fc9b1643e45f))
* **observability:** MetricsHooks 型 + MetricsCollector を prom-client ベースで実装 ([819b238](https://github.com/yohi/nexus/commit/819b238048d754daff644e1e015a95ecc8b4fa6e))
* **observability:** MetricsHttpServer を node:http で実装 ([374fac4](https://github.com/yohi/nexus/commit/374fac4c3aaa53d5bb210b9d9c7650f63809f7ff))
* **observability:** Observability Dashboard 実装計画のドキュメントを作成 ([8b3d4a9](https://github.com/yohi/nexus/commit/8b3d4a9dfd0aa9786f937257671ad535b6fa61a2))
* **observability:** メトリクスサーバーのポート取得機能と動的ポート割り当てを実装 ([a14f35d](https://github.com/yohi/nexus/commit/a14f35df5e569622fb98f0dd9c4e0f6608902388))
* **observability:** 監視フックの統合テストを追加し、ドキュメントを更新 ([f547d08](https://github.com/yohi/nexus/commit/f547d0847df0fa28cb5fb7375acd62d40f7242ec))
* **observability:** 観測可能性メトリクスを追加・更新 ([70f4b31](https://github.com/yohi/nexus/commit/70f4b3125631dbed7d7535708711853f115294f3))
* **server:** オブザーバビリティHTTPサーバーを導入 ([c291380](https://github.com/yohi/nexus/commit/c291380e4a2c00e609629797ce7fa800573f177c))


### Bug Fixes

* **bin:** dashboard CLI の起動処理を堅牢化 ([9f82d6d](https://github.com/yohi/nexus/commit/9f82d6dcaea8f200442475429c10f921c3b17154))
* Codacyの指摘対応、ルートハッシュ計算の不備修正、およびテストコードの正常化 ([db92d9f](https://github.com/yohi/nexus/commit/db92d9f9b636215dd3b0fb75f48304db9c5ade93))
* **dashboard:** allow getValue to search all metric values for matching labels ([d7ed4bc](https://github.com/yohi/nexus/commit/d7ed4bcf49b20fd1e5b961c4e3ed40904c445879))
* **dashboard:** allow useMetrics to re-connect when props change ([6c31c14](https://github.com/yohi/nexus/commit/6c31c142f9fef7ebc69ded533bed3220442698cb))
* **dashboard:** Codacy設定とUIリファクタリング ([ecfa1cc](https://github.com/yohi/nexus/commit/ecfa1cc2a864a4599c777653e87e3c238a3a5338))
* **dashboard:** correct import paths and implement quit handler ([ad4c8a6](https://github.com/yohi/nexus/commit/ad4c8a6fad265d33d3af9baa9b1e2aa722b8f30d))
* **dashboard:** fix CLI entrypoint and downgrade React to 18.3.1 for Ink compatibility ([14119c9](https://github.com/yohi/nexus/commit/14119c9e78b04d38cadf03e1f0be83029abd4c47))
* **dashboard:** TUIレイアウト崩れと絵文字の幅計算に伴う表示のズレを修正 ([1d30429](https://github.com/yohi/nexus/commit/1d3042988a0310fc7b0c28d105db412388040429))
* **dashboard:** ダッシュボードCLIの堅牢化とメトリクス表示の精度向上 ([8e203cb](https://github.com/yohi/nexus/commit/8e203cbfea5644b58503d09aceeca6ec332ccfc5))
* **dashboard:** メトリクス取得の脆弱性修正と信頼性向上 ([6ad16ae](https://github.com/yohi/nexus/commit/6ad16ae2a2081bea56f3ae29f9dd3434a36faf0d))
* **dashboard:** 設計書に合わせてCLI引数解析とTUIレイアウトを修正 ([c30c7e1](https://github.com/yohi/nexus/commit/c30c7e1f60db5bdd895e00c150fc715a06692443))
* IMetadataStoreインターフェースでgetChildrenとhasChildrenがnullを許容するように修正 ([dd622aa](https://github.com/yohi/nexus/commit/dd622aa81a356ff4740ce87474934df4beffc246))
* **indexer:** async キーワードを削除 ([41679db](https://github.com/yohi/nexus/commit/41679db4ff8cfefbd97528d2ade5d7645b5b558c))
* **indexer:** EventQueue で非同期メトリクスフックの rejection を処理 ([733a935](https://github.com/yohi/nexus/commit/733a935b85a645fec0ded3d4a74d3dc865ac1acc))
* **indexer:** MetricsHook の戻り値チェックによるビルドエラーを修正 ([a248a33](https://github.com/yohi/nexus/commit/a248a332a6d34a9b6b13a170bf32302c2ffcf5a0))
* **indexer:** removeDeadLetterEntriesをentries.deleteの前に移動 ([ef1d099](https://github.com/yohi/nexus/commit/ef1d09917ae026cf33b117a2a7113a795b04f1f7))
* **indexer:** ルート直下の.gitを無視できない問題を修正しデフォルト除外リストを拡充 ([3b8695c](https://github.com/yohi/nexus/commit/3b8695ca41f2cd9f2d0818710eb8efff8b234011))
* LanceDBのベクトル列認識を改善し、ハッシュ更新の不備を修正 ([afd7a83](https://github.com/yohi/nexus/commit/afd7a834adab32fc16f03602b321cc3645c5688f))
* LanceDBの型推論エラーとスキーマ不整合を修正し、テストを軽量化 ([28eb199](https://github.com/yohi/nexus/commit/28eb1999326898a1905eae9a93c948a4f652bcae))
* LanceDBの型推論エラーの修正とストレステストの期待値調整 ([53c6033](https://github.com/yohi/nexus/commit/53c60333574597e9e4588f82caa7784fdbcc9bad))
* Lintエラーとシンタックスエラーを修正 ([233a4fa](https://github.com/yohi/nexus/commit/233a4fad9f6aa456349aca7bf6911e7146a405c0))
* Math.random()を暗号学的に安全なrandomUUID()に置き換え ([3f0c78c](https://github.com/yohi/nexus/commit/3f0c78c94767168d2533618d676936a9f0d11797))
* metadata-storeのLintエラーを修正 ([21d2801](https://github.com/yohi/nexus/commit/21d28015992c1b77cac3ed2e5f79a1004b301840))
* **metrics:** プロトタイプ汚染攻撃から保護 ([d3a3f1f](https://github.com/yohi/nexus/commit/d3a3f1f4302d3f70518f3a6d5925aeaaa779881a))
* **observability:** metrics-collector で droppedTotal リセット時の累積計測を修正 ([fccc41a](https://github.com/yohi/nexus/commit/fccc41ac32fbedb46d37718042e4977d53594439))
* **observability:** メトリクスコレクタにおけるキューごとのドロップカウントとリセット検出の改善 ([43fd7ba](https://github.com/yohi/nexus/commit/43fd7bab916c8bff7c59f755e80e4d922fc8a9e6))
* **observability:** メトリクスポートの環境変数解析の堅牢性を向上 ([3385fef](https://github.com/yohi/nexus/commit/3385fef57fdc0d662347e96a450e31158aad6754))
* **storage:** ベクトルストアのデータ初期化とテストクリーンアップ ([2ac025b](https://github.com/yohi/nexus/commit/2ac025b72748fad31e93ec49bd7ad817fd5533ae))
* upsertChunksをアトミック化し、更新途中の不整合を防止 ([a2b6846](https://github.com/yohi/nexus/commit/a2b6846c02f7d2213a33d2e10d00371456a03fff))
* upsertChunksを一時テーブルを用いた真のアトミック更新に修正し、初期化時のスキーマチェックを追加 ([2a79fbc](https://github.com/yohi/nexus/commit/2a79fbc65bb88ce49d3d9bd7c07136c943ce6b2f))
* VectorStoreの堅牢化とストレステストのインデックス修正 ([a84d6df](https://github.com/yohi/nexus/commit/a84d6df290bba0f3eb077112b5545dd69a20ea1f))
* **watcher:** デフォルトの無視パスから 'env' を削除し、挙動を明確化 ([0db0242](https://github.com/yohi/nexus/commit/0db02422c2068bbb14f90411d4215c6b505113f3))
* すべての指摘対応とテスト修正を確実に反映 ([5104841](https://github.com/yohi/nexus/commit/5104841015adefbae8b2a44d96aa6c90161b1975))
* ハッシュ更新ロジックの修正、LanceDBのスキーマ推論改善、およびテストのawait漏れ修正 ([30ed0ee](https://github.com/yohi/nexus/commit/30ed0ee8972c6586e24f2484c8fc2e1e2c30cb8f))
* 不要なESLintルールへの参照を削除 ([81facc2](https://github.com/yohi/nexus/commit/81facc27bd35f723dda2203c9ba8cd87d60d6323))
* 不要な条件判断とフォールバックを削除し、型定義に合わせる ([505145a](https://github.com/yohi/nexus/commit/505145af8e8f8c372cf04c924cb635c5689de59c))
* 型注釈の追加と不要なeslint-disableの削除 ([81b3f2d](https://github.com/yohi/nexus/commit/81b3f2d6f495620c1b12ba85a910113deca2dd8b))
* 未使用変数 tmpTable を削除してLintエラーを修正 ([ee85bf7](https://github.com/yohi/nexus/commit/ee85bf7b4670db77ded926b68258821d425d99bf))
* 欠落したフィールドの復元とテストファイルの構文エラー修正 ([a8bab16](https://github.com/yohi/nexus/commit/a8bab16f35e76f3243f7eab8063ecc368ade8c1a))
* 誤検知による不要な条件判断の警告を抑制 ([252943a](https://github.com/yohi/nexus/commit/252943a8718f30ddeb25629a80511a2af953b045))


### Performance Improvements

* **indexer:** MerkleTree のオンデマンド・ロード化とベクトル書き込みのバッチ化によるメモリ最適化 ([c1650f6](https://github.com/yohi/nexus/commit/c1650f6e915c50b4caf87fef4931b972aadea6a5))
* MerkleTreeの更新を一括化し、SQLiteのバッチ処理効率を大幅に向上 ([7a619cd](https://github.com/yohi/nexus/commit/7a619cd29580b682bcb3d6024581a22eb3869b62))
* upsertChunksのオーバーヘッドを削減し、ストレステストを軽量化してタイムアウトを修正 ([78da607](https://github.com/yohi/nexus/commit/78da6073c3ac37fd2020ca4a3a6aad569cd9fb85))
* upsertChunksの高速化・メモリ最適化とストレステストの調整 ([d907213](https://github.com/yohi/nexus/commit/d907213dffb4a2c6a48446ccf3cfbcc33546cef2))
* VectorStoreの統計取得を1クエリに集約して高速化し、テスト負荷を再調整 ([f24119d](https://github.com/yohi/nexus/commit/f24119df6635a83b24c55a79d12bffd320e86092))
* ベクトルストアの削除処理をバッチ化して高速化し、ハッシュ計算の無限ループを防止 ([1261ab8](https://github.com/yohi/nexus/commit/1261ab8b314f88de64c464ea9865b20a5834deae))
* ベクトルストアの型推論を安定化し、ストレステストを極限まで軽量化 ([d769934](https://github.com/yohi/nexus/commit/d769934df555cedfdc6b5eea673a71404f144639))

## [1.4.1](https://github.com/yohi/nexus/compare/v1.4.0...v1.4.1) (2026-04-15)


### Bug Fixes

* **indexer:** .git などの不要なディレクトリの監視を最適化 ([2604740](https://github.com/yohi/nexus/commit/2604740642f18d459c023959a0e4dc37e2ffa3ce))
* **security:** エラーメッセージのパス漏洩防止を強化し、無視パスの正規化ロジックを共通化 ([d393410](https://github.com/yohi/nexus/commit/d393410e5f12f10926c34aba069127934a8dc1b3))
* **server:** エラーメッセージからのパス漏洩を防ぐためのサニタイズを改善 ([d2b491c](https://github.com/yohi/nexus/commit/d2b491cc6dee0f4835924797bad2acf8c86b6967))
* **server:** エラーメッセージのパス漏洩防止と無視パス正規化の改善 ([feb076b](https://github.com/yohi/nexus/commit/feb076bd164afbbf0453f7a1c881dc4b1a7b5f61))
* ファイル監視の無視パス処理強化とパス漏洩防止 ([7744eaa](https://github.com/yohi/nexus/commit/7744eaa08079d5de5342e6f78c5f56fc95233ec8))

## [1.4.0](https://github.com/yohi/nexus/compare/v1.3.0...v1.4.0) (2026-04-15)


### Features

* **indexer:** インデクサーログにローテーションとキューイング機能を追加 ([0267c27](https://github.com/yohi/nexus/commit/0267c27eae053b22360194325544e44b4e751b67))
* **indexer:** ディレクトリ走査時の無視パス検出ロジックを強化 ([0e0ae3b](https://github.com/yohi/nexus/commit/0e0ae3bf42e88f63eff0ac854ac1984b1792cd1c))
* **indexer:** 進捗ログ処理の改善 ([3b6e947](https://github.com/yohi/nexus/commit/3b6e947f681afa7817ee61b0a3a864c7fa8161da))
* インデクサーの進捗ログ出力機能を追加および除外パス設定の改善 ([590acea](https://github.com/yohi/nexus/commit/590acea7e58ca754daa134d1ea6ae3ab3d24b37d))


### Bug Fixes

* **indexer:** Ollamaのハング対策とログローテーションのデッドロックを修正 ([bde7830](https://github.com/yohi/nexus/commit/bde7830af7a605917f0e0eda5d84b04f03727773))
* Lint エラー（未使用変数・不要な async）を修正 ([c20e242](https://github.com/yohi/nexus/commit/c20e2427119cec4fa9036f1a1f7588b66864e1a1))
* **plugins:** Ollama タイムアウト処理を改善し、ハングを防止 ([83c379c](https://github.com/yohi/nexus/commit/83c379c1085a0b4f87f586cf4b4159d031669d07))
* **server/factory:** ログファイルローテーションの失敗を無視するように修正 ([f396cd1](https://github.com/yohi/nexus/commit/f396cd13d030902e95aa7ea702c9a83e221e6643))
* **server:** インデクサーのログローテーションとエラーハンドリングを強化 ([a7ef072](https://github.com/yohi/nexus/commit/a7ef0723f2739d4d195c0a9a88f7f80cf6faa699))
* **server:** インデクサーのログローテーションにおけるバイト数誤算を修正 ([0ffe9bc](https://github.com/yohi/nexus/commit/0ffe9bc6fad428abd1c1c9c5558dc3bc7654e66a))
* **server:** ログローテーションのサイズ制限を修正 ([b8861ee](https://github.com/yohi/nexus/commit/b8861ee72a82530c7f740ebf2c60ea7430191ea4))

## [1.3.0](https://github.com/yohi/nexus/compare/v1.2.0...v1.3.0) (2026-04-13)


### Features

* MCPサーバーとして起動するためのエントリーポイントを追加 ([5e6a456](https://github.com/yohi/nexus/commit/5e6a456b1f4098ad5c9e6f548044dd21083a17cf))
* projectRootの動的解決と再インデックス・リカバリ機能の実装 ([4d95373](https://github.com/yohi/nexus/commit/4d953737fabf6cebf55ecde361bb01a5ba239077))
* **server:** サーバーファクトリのリファクタリングとMCP連携のための基盤整備 ([1ab25fe](https://github.com/yohi/nexus/commit/1ab25fe1d2011ee37ca0a270c32f9b6ef711895d))


### Bug Fixes

* **docs:** AGENTS.md の記述重複と階層構造のバグを修正 ([45ca4b9](https://github.com/yohi/nexus/commit/45ca4b96ca6f52d8dcd5e69aeeb3c538d56e6f51))
* **server:** resolve listener leak in startDrainLoop by using signal-aware sleep ([7cc00e2](https://github.com/yohi/nexus/commit/7cc00e24f4e4ee475a3bf536393e2e589d5baebf))
* **server:** resolve unsafe any-type lint errors in RipgrepEngine spawn ([c0a500a](https://github.com/yohi/nexus/commit/c0a500a1fd4dc185153bd09277eb60581e3780b6))
* **server:** イベント処理マネージャーにおけるフルスキャンPromiseの競合状態を修正 ([b62be67](https://github.com/yohi/nexus/commit/b62be67e8bcb569d25ea1ce9f476b1ab6c636b43))
* **server:** サーバーファクトリのエラーハンドリングとリソース管理を強化 ([4909119](https://github.com/yohi/nexus/commit/49091198c46094ea88bcf2fc1808e6519ce9b459))
* **server:** サーバー実行とバックグラウンド処理の安定性向上 ([497aca0](https://github.com/yohi/nexus/commit/497aca08f327e44be67283972a2db94c38647451))
* **server:** 埋め込みプロバイダーのエラーハンドリングを改善し、CI設定を調整 ([83e2618](https://github.com/yohi/nexus/commit/83e26180e0695ba397a865e2761af0f1bad15e58))
* src/bin/nexus.ts の ESLint エラーを修正 ([b8c7499](https://github.com/yohi/nexus/commit/b8c74999c839e1a7321698d4daf832753cfde7a8))
* デッドロックの解消、イベントキューのドレイン、およびシャットダウン処理の改善 ([720e25a](https://github.com/yohi/nexus/commit/720e25a1115308a79a81c95c807db24da042c918))
* 非同期コールバックの実行構造を修正 ([b1027e7](https://github.com/yohi/nexus/commit/b1027e75a0d3ce982c6e04feb16d069ccc28aada))

## [1.2.0](https://github.com/yohi/nexus/compare/v1.1.0...v1.2.0) (2026-04-12)


### Features

* complete remaining implementation tasks ([c76abb5](https://github.com/yohi/nexus/commit/c76abb53fb6426181ac69f6e5bfe1349e057df61))
* Nexusのセットアップとビルド構造の修正 ([9bfb69c](https://github.com/yohi/nexus/commit/9bfb69ca9cb81c3029382a79d03e8a3b4ec380c7))
* **pipeline:** idle compaction タイマーとライフサイクル管理を追加 ([1e5dc6f](https://github.com/yohi/nexus/commit/1e5dc6f375513f660e7ffeaf2cbe3bed28c7fd04))
* **pipeline:** reindex 後の compactAfterReindex と stop() での close() を追加 ([feb2b79](https://github.com/yohi/nexus/commit/feb2b79fd4fa2d10a95cd475da1ecdf68dbd7e70))
* **plugins:** embedding プロバイダーの実装と基盤整備 ([9a3e0a2](https://github.com/yohi/nexus/commit/9a3e0a283fb72b36a1096410675a148514b2e93d))
* storage config enhancements and vector store tests ([6bc4496](https://github.com/yohi/nexus/commit/6bc449647dcf7acb6d60ea1e1c736e1561426230))
* **storage:** compactAfterReindexに設定オプションを追加 ([a2e4a6d](https://github.com/yohi/nexus/commit/a2e4a6dbb4664c74ee9941cbfa2dc9cca99cea36))
* **storage:** LanceDB統合のためVectorStoreのクローズ処理を堅牢化 ([83bb526](https://github.com/yohi/nexus/commit/83bb526c36e7f8805c77a61beb5aef1054c5a84e))
* **storage:** LanceVectorStore を @lancedb/lancedb 実装に全面書き換え ([e1f2782](https://github.com/yohi/nexus/commit/e1f2782e9ec8fdecc48233c1b3b8888a79be9528))
* **storage:** LanceVectorStoreに距離フィールド追加と初期化処理の改善 ([f8c50fe](https://github.com/yohi/nexus/commit/f8c50fea55159379874339f67b59e16c3e8e38cb))
* **storage:** LanceVectorStoreのライフサイクル管理と操作保護を強化 ([9e27297](https://github.com/yohi/nexus/commit/9e272978cb7ad6fce3accb4e04d80ce994a775fc))
* **storage:** バッチサイズデフォルト値設定とバリデーション、テスト改善 ([927cb6d](https://github.com/yohi/nexus/commit/927cb6d9dff30c95125ab29389635a9c0ad2515f))
* **storage:** フィルタ値検証・エスケープユーティリティを TDD で実装 ([ac8da36](https://github.com/yohi/nexus/commit/ac8da3662bd04700c64a6d96b5d1cc9093d92361))
* **storage:** ベクトルストアの初期化と次元不整合チェックを強化 ([e15db10](https://github.com/yohi/nexus/commit/e15db10b235d70e1d70d64aff2ddfbeaed0fd7a1))
* **storage:** ベクトルストアの総ファイル数追跡を実装 ([4e5dab2](https://github.com/yohi/nexus/commit/4e5dab236f2d44fa61047e374f59d588221470a2))
* **types:** IVectorStore に close() メソッドを追加 ([52f3491](https://github.com/yohi/nexus/commit/52f34913230be818b4072c47360d1065918b9eaf))
* エンベディング処理にタイムアウト設定を追加 ([96f7ea2](https://github.com/yohi/nexus/commit/96f7ea274aeecc05cbefb6cdc7156724a625ede8))


### Bug Fixes

* **embeddings:** Embeddingプロバイダーの堅牢性向上とテストヘルパーの改善 ([bbb8552](https://github.com/yohi/nexus/commit/bbb8552395980fed2aa823d18b3556b9e6e409d1))
* **openai-compat:** OpenAI互換APIのレスポンス検証とエラーハンドリングを改善 ([89cc0c9](https://github.com/yohi/nexus/commit/89cc0c91a7ada02ba0a85ecebeef1259437e010d))
* **plugins/embeddings:** OpenAI互換埋め込みプロバイダーのタイムアウトとURL構築を改善 ([423ec66](https://github.com/yohi/nexus/commit/423ec66f476b1f9fcbf11720629c96f3fcc616be))
* **plugins/embeddings:** OpenAI互換埋め込みレスポンスのバリデーション強化 ([fde7010](https://github.com/yohi/nexus/commit/fde7010c9de1e33721a3070e7dfea43fb9f1dd6b))
* **storage:** add optional timeoutMs argument to IVectorStore.close() ([1f4d323](https://github.com/yohi/nexus/commit/1f4d323435d7ee2ba8ce6d0e66df7337578506b1))
* **storage:** LanceDB カラム名を小文字に統一し SQL フィルタの互換性を改善 ([bc6bdb4](https://github.com/yohi/nexus/commit/bc6bdb4a1c01c298164e0bd20d05f76b18b97c0a))
* **storage:** LanceDB ネイティブ API への完全移行と close() / compactIfNeeded の堅牢化 ([2a3704e](https://github.com/yohi/nexus/commit/2a3704ead8cc66ba97d8ba51dcc6a35f91829541))
* **storage:** LanceDBのテーブルメタデータ更新処理を安全に実行 ([c5486d1](https://github.com/yohi/nexus/commit/c5486d14347cf0d9822f7ee45d7873ee0899ddae))
* **storage:** LanceVectorStore で埋め込みの欠損とDB未初期化に対応 ([adc2971](https://github.com/yohi/nexus/commit/adc2971815cbdd415eb121ba2f8988554a366128))
* **storage:** LanceVectorStore の close メソッドにおける inflightOps=0 時の早期解決を保証 ([a68ddc5](https://github.com/yohi/nexus/commit/a68ddc5237591352808b791d99b593c47b75a961))
* **storage:** LanceVectorStore の compact メソッドにおける Promise 処理を改善 ([0342990](https://github.com/yohi/nexus/commit/0342990e4b11444d8f21234c60212e691e7c57ff))
* **storage:** LanceVectorStore の lint エラーとテスト失敗（削除・整合性・型推論）を修正 ([b9f40f4](https://github.com/yohi/nexus/commit/b9f40f43e21b8ffd5af4470e7ade1559fde113f9))
* **storage:** LanceVectorStore のパスフィルタリングとコンパクションロジックを改善 ([080a40f](https://github.com/yohi/nexus/commit/080a40fb1941732e52cdc9b9b4ed1bbcd6283d9b))
* **storage:** LanceVectorStore のベクトル初期化とハッシュ値処理を修正 ([8440823](https://github.com/yohi/nexus/commit/8440823d6ecfa908dbc441cb9f8ee4544f179a81))
* **storage:** LanceVectorStore のメタデータ処理とリソース管理を改善 ([9e4075a](https://github.com/yohi/nexus/commit/9e4075a2a60ebb1d11243eee76ee3920c3ce7d8a))
* **storage:** LanceVectorStore の接続処理と次元検証を強化 ([5a4bdf9](https://github.com/yohi/nexus/commit/5a4bdf9e20d08a7d4a0d8457bba23969e69504e4))
* **storage:** LanceVectorStore の閾値 0 時のコンパクション条件を修正 ([40e8c71](https://github.com/yohi/nexus/commit/40e8c716a2f6df119eb7ee03c0960ccf899036f9))
* **storage:** LanceVectorStore: クローズ時の初期化処理を防止 ([427bd92](https://github.com/yohi/nexus/commit/427bd922e4e760cb858ec0c9bdce2f2f24bbf4a0))
* **storage:** LanceVectorStore: ミューテックス処理でのプロミスチェーンエラーを修正 ([09f1a02](https://github.com/yohi/nexus/commit/09f1a024e37a85cf0954d2bb5c6e24be9259e3b8))
* **storage:** LanceVectorStore.search でコサイン類似度メトリックを明示的に指定 ([9ae1205](https://github.com/yohi/nexus/commit/9ae12058a20ca79c311504b80a1495649f035363))
* **storage:** LanceVectorStoreのreset()でtotalFilesをリセットし、初期化時のエラーチェックを強化 ([1c5d40a](https://github.com/yohi/nexus/commit/1c5d40af02e719d0b89244ac5e7fd0ed82cd2b6f))
* **storage:** LanceVectorStoreのクリーンアップ処理を型安全に ([d4c60ba](https://github.com/yohi/nexus/commit/d4c60ba3a7152022b4243d9716382031e9c714c3))
* **storage:** LanceVectorStoreのメタデータ永続化とデータ検証を強化 ([f311963](https://github.com/yohi/nexus/commit/f311963f465b39159d3c82f082e61624d2bdfd6b))
* **storage:** LanceVectorStoreのリソース解放とシグナル購読、検索メトリクスを修正 ([748f283](https://github.com/yohi/nexus/commit/748f283ce85720bdf03854f64bfdb6695a8dda39))
* **storage:** replace 'any' casting with unknown Record type for LanceDB resource cleanup to resolve ESLint errors ([869827b](https://github.com/yohi/nexus/commit/869827b0bd828f9291ed4fac335f3f98bf2a9a26))
* **storage:** コンパクション処理の堅牢性向上とテスト追加 ([6ad0ab1](https://github.com/yohi/nexus/commit/6ad0ab188c814c5a247a1996500483918c23d96e))
* **storage:** テストのクリーンアップ処理のエラーハンドリングを改善 ([0a5d7ce](https://github.com/yohi/nexus/commit/0a5d7ce2afeb13c7425b0b10ea0697e3d9d129dc))
* **storage:** ベクターストアの書き込み競合を防ぐミューテックスを導入 ([9d5771c](https://github.com/yohi/nexus/commit/9d5771c129d4ec8fcfd4ff902cc78bf4cee358e8))
* **storage:** ベクトルストアの競合問題とエラーハンドリングを改善 ([4470c19](https://github.com/yohi/nexus/commit/4470c19ecd164419173c5ddf2111d253653fd037))
* **storage:** メタデータが無効または欠落している場合にtotalFilesを計算するように保証 ([d166394](https://github.com/yohi/nexus/commit/d1663945a65238bd110be04cfbc6e42a8cf3ce10))
* **storage:** メタデータの staleCount および lastCompactedAt 解析を修正 ([2ae5b89](https://github.com/yohi/nexus/commit/2ae5b8928177aad9b5904a97121ece0e456ac838))
* **storage:** 一時ディレクトリ名生成の衝突問題をUUIDで解決 ([f4bcc88](https://github.com/yohi/nexus/commit/f4bcc886f785248479f17d6f62331fb0a6f2b953))
* **vector-store:** closeメソッドの冪等性を確保 ([973ba44](https://github.com/yohi/nexus/commit/973ba44fb45b1b67de1bc0baf96e6718d1ddebe7))
* **vector-store:** ベクトルストアのコンパクション、アップサート、およびパイプラインの開始処理を修正 ([14b62e9](https://github.com/yohi/nexus/commit/14b62e9533b4b5ae67829bb206aed973d8f3dd17))
* 既存の LanceVectorStore ユニットテストに dbPath を追加 ([71c2c91](https://github.com/yohi/nexus/commit/71c2c910ef981c8e49d5291444fc9911b9bcb508))
* 既存の LanceVectorStore ユニットテストに dbPath を追加 ([a0d15f5](https://github.com/yohi/nexus/commit/a0d15f571b7529c6a723ba40e624731b107e0e68))

## [1.1.0](https://github.com/yohi/nexus/compare/v1.0.0...v1.1.0) (2026-04-09)


### Features

* AIエージェントによる自動セットアップ用のAGENTS.mdとbootstrapスクリプトを追加 ([b2d1cca](https://github.com/yohi/nexus/commit/b2d1cca10de6c7ddfbcbda973983d478a5bb670d))


### Bug Fixes

* AIエージェント向けプロンプトの明示化とエラーハンドリングの改善 ([869e6d2](https://github.com/yohi/nexus/commit/869e6d25402bbe5ad4927ea5f0ed64d4195f3c4d))

## 1.0.0 (2026-04-09)


### ⚠ BREAKING CHANGES

* **indexer:** 孤立ノードGCにベクターストア対応を追加、サーバーエラーハンドリングを改善

### Features

* add warning when DLQ recovery loop is started twice ([5ae5c33](https://github.com/yohi/nexus/commit/5ae5c3398a0c12a2e031094788ea1f4aac4b0581))
* **config, plugins:** 設定読み込みの堅牢化とヘルスチェック結果の構造改善 ([c3d5d36](https://github.com/yohi/nexus/commit/c3d5d36140300e82a589619815cf22cb1cc0f78e))
* **core:** 設定ロードとプラグイン登録を追加 ([7f071d9](https://github.com/yohi/nexus/commit/7f071d964aef58211c10d6dd87f12b99a6670101))
* **core:** 設定ロードとプラグイン登録を追加 ([11eee4a](https://github.com/yohi/nexus/commit/11eee4a758a3ae82bbce29fd8938ec46548fb6b2))
* **core:** 設定ロードとプラグイン登録を追加 ([815c3b5](https://github.com/yohi/nexus/commit/815c3b54e6e94b8d8447fa85bf6adbf480b7b6c0))
* **core:** 設定ロードとプラグイン登録を追加 ([3b40168](https://github.com/yohi/nexus/commit/3b401680bbd28a59b63e6f2470a54db22447ff76))
* **event-queue:** イベントキューの処理を段階化し、堅牢性を向上 ([ba2ff7d](https://github.com/yohi/nexus/commit/ba2ff7d66f15defc4d3290188e428a7feeacc228))
* GitHub Packages への公開設定とリリース自動化の導入 ([a6bea2c](https://github.com/yohi/nexus/commit/a6bea2c1cf2ea49f6dd951b30d8423662b66c1e1))
* **go:** ジェネリクスを持つ関数・メソッドの検出をサポート ([eb65a6f](https://github.com/yohi/nexus/commit/eb65a6f26c1be2e25cb78fbeeb49c8bd61c92ffe))
* **indexer:** backpressure状態遷移を追加 ([bd3f43c](https://github.com/yohi/nexus/commit/bd3f43c755bbee85a6af43b44f50b0f9ca7fdb8f))
* **indexer:** DLQの定期リカバリ起動を追加 ([fab821f](https://github.com/yohi/nexus/commit/fab821f9c9325daf3551fc9087d029d31ecc0495))
* **indexer:** DLQの永続化と回復基盤を追加 ([e4745e3](https://github.com/yohi/nexus/commit/e4745e321f524f0f5eff5f4d8222f456dc9538de))
* **indexer:** DLQリカバリループの開始/停止ロジックを改善The user wants a commit message based on the provided diff and context. ([f03b632](https://github.com/yohi/nexus/commit/f03b6322b87228efe5ffb686b3e49d8bc9b4a770))
* **indexer:** イベントキューのデバウンスとマージロジックを実装 ([8c8e138](https://github.com/yohi/nexus/commit/8c8e138885f08986e712cbe7b53393e5865db085))
* **indexer:** イベントキューの監視強化とパイプラインの効率化 ([af5ae06](https://github.com/yohi/nexus/commit/af5ae06aaad8411eaa927844b53cb53bd39931f2))
* **indexer:** インデクサーパイプラインのインターフェース追加と再インデックス機能強化、イベントキューの改善 ([30bbeba](https://github.com/yohi/nexus/commit/30bbebab89c5e85dc3ad42da98ff5372104ee7da))
* **indexer:** ディレクトリ削除時の孤児ノードを掃除 ([97bc1d5](https://github.com/yohi/nexus/commit/97bc1d58215aaf36ae693dfb9404bbf2c53fdd51))
* **indexer:** ファイル移動処理の堅牢化とvector storeのバグ修正 ([245a5ae](https://github.com/yohi/nexus/commit/245a5aea5e11b9f64c60e8446c154f8cfb7de1e8))
* **indexer:** リネーム時の再埋め込みを回避 ([5637a36](https://github.com/yohi/nexus/commit/5637a367ecf61a68ddec91b741d652a8465663f4))
* **indexer:** 孤児MerkleノードのGCを追加 ([3f627b4](https://github.com/yohi/nexus/commit/3f627b4aace10610c15f48974b2d47415e8db2ca))
* **indexer:** 孤児ノード削除処理の並列化とp-limit導入 ([be664b0](https://github.com/yohi/nexus/commit/be664b06003ab13d9b3fb4ff3e37da58e76f806c))
* **indexer:** 孤立ノードGCにベクターストア対応を追加、サーバーエラーハンドリングを改善 ([eac8d1b](https://github.com/yohi/nexus/commit/eac8d1b45dd07798e2cc8196cfd912ae478ac875))
* **languages:** Python 3.12 ジェネリクス対応とGoパーサーの堅牢性向上 ([8feb3b3](https://github.com/yohi/nexus/commit/8feb3b31c381b34077a7be75a70775296643e201))
* **mcp-server:** 入力パスのサニタイズ機能を追加 ([96b2914](https://github.com/yohi/nexus/commit/96b2914163858c423619a0726a98d3f63834a525))
* Phase1 Step1.1のプロジェクト基盤を追加 ([2ed4f45](https://github.com/yohi/nexus/commit/2ed4f4543b67d062170431b1d5941a1c3745605b))
* Phase1 Step1.2の共有型定義を追加 ([4380f7d](https://github.com/yohi/nexus/commit/4380f7d9f106ae3dc6bf07d32a50f04e7e6ee5fb))
* Phase1 Step1.3のMetadata Storeを実装 ([379617c](https://github.com/yohi/nexus/commit/379617c209c9d7da3881aae169c5673b8cefbe73))
* Phase1 Step1.4のMerkle Treeを実装 ([b7e7088](https://github.com/yohi/nexus/commit/b7e7088db365f8d13dcdfdb99de48014d790e01e))
* Phase1 Step1.5-1.7を実装 ([54882ba](https://github.com/yohi/nexus/commit/54882baa15affaddf7a082f8079e2d5d0e5ac406))
* Phase1 Step1.8-1.10のunit実装を追加 ([fe9c08f](https://github.com/yohi/nexus/commit/fe9c08f6b4ad2a34fab9fb6a75b64d0b13e74426))
* **plugins:** Go言語パーサー強化とイベントキューエラーハンドリング修正 ([d46d45b](https://github.com/yohi/nexus/commit/d46d45bcd8c6bc5c9b8218c95c07afbb99f790c8))
* **plugins:** PythonとGoの言語プラグインを追加 ([c9b17e4](https://github.com/yohi/nexus/commit/c9b17e4fd4b33fe3920abc9da969a7ea2a054017))
* **plugins:** TypeScriptでexportされた変数と関数を解析する機能を追加 ([e21e8db](https://github.com/yohi/nexus/commit/e21e8dbea09c4fd9ed11cba8927046987dc1f946))
* **plugins:** プロバイダー名の取得機能追加とヘルスチェックの堅牢性向上 ([e12dd06](https://github.com/yohi/nexus/commit/e12dd0634bce2f6747103afebef9c10c8549ed34))
* **plugins:** 埋め込みプロバイダー一覧機能の追加と設定値のトリミング改善 ([deccc87](https://github.com/yohi/nexus/commit/deccc87c40e29a4dbcb9891d1e3f9161fd7365e6))
* **search:** grep engine の土台を追加 ([e201bb6](https://github.com/yohi/nexus/commit/e201bb6e112409883f388e6542a2a3b8ac5a7f6c))
* **search:** grep engine の土台を追加 ([49033a9](https://github.com/yohi/nexus/commit/49033a9e9cda5623d21699aab48422cb3b2aafaa))
* **search:** grep engine の土台を追加 ([007d389](https://github.com/yohi/nexus/commit/007d389b21a953497da475180efcb0a042cb81c0))
* **search:** grep engine の土台を追加 ([4bac295](https://github.com/yohi/nexus/commit/4bac295228f606a72b28bdc7d12a95bf4ba7cad5))
* **search:** RRF オーケストレーターを追加 ([5003970](https://github.com/yohi/nexus/commit/5003970c9585199d2adaab03b6696f401c4a47a0))
* **search:** RRF オーケストレーターを追加 ([7c0451d](https://github.com/yohi/nexus/commit/7c0451df23c56853ae55a376e50cdc030f6ee85e))
* **search:** RRF オーケストレーターを追加 ([2da7765](https://github.com/yohi/nexus/commit/2da776549010e0233743f75e5c1ebb80e6c96114))
* **search:** RRF オーケストレーターを追加 ([4ac8d5d](https://github.com/yohi/nexus/commit/4ac8d5dc7ceccd671f4a21f8d0fa923500d19736))
* **search:** SearchOrchestrator にロギング機能を追加 ([692f64c](https://github.com/yohi/nexus/commit/692f64c88e160c62d4c3d9d77caecf86de117a99))
* **search:** semantic search を追加 ([b0049e2](https://github.com/yohi/nexus/commit/b0049e22135279d2b29a730862f5e2fee88d2ab2))
* **search:** semantic search を追加 ([71a250a](https://github.com/yohi/nexus/commit/71a250adf1849d611c61740e68a93acec2561ca0))
* **search:** semantic search を追加 ([9779226](https://github.com/yohi/nexus/commit/9779226d24766021f30ef6ec648426d5223116de))
* **search:** semantic search を追加 ([1c1efab](https://github.com/yohi/nexus/commit/1c1efab519ab7176469b0451bee60f2a3fb3a34b))
* **search:** フルリインデックス中のデススパイラル防止と grep インターフェース導入 ([03f06d4](https://github.com/yohi/nexus/commit/03f06d435474db452aa0a4af7943efe81f002fdf))
* **search:** 検索機能の拡張と堅牢性の向上 ([dbc936f](https://github.com/yohi/nexus/commit/dbc936fc5ce80dab1dae2bad60e215abbde9bb20))
* **server:** abort伝播と入力検証を検索ツールへ統合 ([3596948](https://github.com/yohi/nexus/commit/35969483b5a569a6dbfad8fcdffa5cc3b0d31d1a))
* **server:** abort伝播と入力検証を検索ツールへ統合 ([9b4026d](https://github.com/yohi/nexus/commit/9b4026d00d45d3654f58a031cdafc969b282b9bc))
* **server:** errorResultのセキュリティ強化とcloseメソッドの安全な実装 ([1e11bb7](https://github.com/yohi/nexus/commit/1e11bb7c81b865cab806193f40303d8e304b8b21))
* **server:** errorResultのホワイトリストを厳格化 ([36fc333](https://github.com/yohi/nexus/commit/36fc333dc83f383ffeb2936efd548fce653def5b))
* **server:** index_statusツールハンドラーにエラーハンドリングを追加 ([11ac994](https://github.com/yohi/nexus/commit/11ac99453a0d42f48c2062baa4bc38fced745b63))
* **server:** MCP サーバーとツール群を追加 ([0a6b3b3](https://github.com/yohi/nexus/commit/0a6b3b34646ada011f4d0f7818a25c84eafc90ba))
* **server:** MCP サーバーとツール群を追加 ([84e7bfb](https://github.com/yohi/nexus/commit/84e7bfbf418d7752815137eb647d1f7e24e523bf))
* **server:** MCP サーバーとツール群を追加 ([a501d6f](https://github.com/yohi/nexus/commit/a501d6f5505478a7120bd8417ac978d7dc623ba0))
* **server:** Phase2 の runtime 初期化フローを追加 ([20efa1e](https://github.com/yohi/nexus/commit/20efa1e21708b6d84426d35ab3dde51441adb136))
* **server:** パス検証をMCPツールに統合 ([8c25f19](https://github.com/yohi/nexus/commit/8c25f19fd0a397fec55d442df5bbdaf5dfb71157))
* **storage:** compactionの再実行フックを追加 ([e1323c9](https://github.com/yohi/nexus/commit/e1323c909723f91ef3eb04af7eecce91e95f32e5))
* **storage:** compactionの待機制御を追加 ([7e0a5d2](https://github.com/yohi/nexus/commit/7e0a5d2276d9d4508387757caf7c3a58b94cea61))
* **storage:** VectorStoreのupsertChunksで外部埋め込みを受け入れ可能にする ([f5d95fc](https://github.com/yohi/nexus/commit/f5d95fcf0252bf0ba2aa4e5555f6828101460f1b))
* **storage:** アイドル時のコンパクションスケジューリングにAbortSignalとタイムアウトを追加 ([4da3c4b](https://github.com/yohi/nexus/commit/4da3c4b05e4bdde066eaddd72e138b4816ad2226))


### Bug Fixes

* address MerkleTree root hash concatenation and spurious await ([167a630](https://github.com/yohi/nexus/commit/167a63041c451ec91fa6563805309a3240d0d67b))
* address review comments for indexer, storage, and plugins ([806c9db](https://github.com/yohi/nexus/commit/806c9db69c5828b7637642862aaa55cf85627011))
* **compaction:** コンパクション中のWatcherイベントオーバーフロー防止 ([948fbb3](https://github.com/yohi/nexus/commit/948fbb36e468d06b18970c6a6fc3e0655bb7fd18))
* **config:** add basic runtime type validation for file config ([f329913](https://github.com/yohi/nexus/commit/f3299130ff083e187702a989e77f67a1e05051d0))
* **config:** implement strict positive integer parsing ([9a52a78](https://github.com/yohi/nexus/commit/9a52a780d7ac629b491e89d76370e185c774f2e1))
* **config:** update default dimensions and re-throw JSON parse errors ([abbc3ca](https://github.com/yohi/nexus/commit/abbc3cabb73114f76f4287fec98c48287c7dc1dd))
* **event-queue:** キューオーバーフロー時にイベントをドロップし、オーバーフロー状態を更新 ([96ca055](https://github.com/yohi/nexus/commit/96ca0559c659ed5ffb938ea2fa6435406d8bc781))
* grepとセマンティック検索結果の統合、およびコードパース処理を改善 ([bea843f](https://github.com/yohi/nexus/commit/bea843f153383c69585f3de3fd74074712ba235d))
* **indexer, storage:** 空ファイルと不正なベクトル値の処理を改善 ([f314847](https://github.com/yohi/nexus/commit/f31484714912a1f31d36a75b56d62cc6071a8610))
* **indexer:** bind recovery callbacks and simplify error payload in pipeline ([62dc5c8](https://github.com/yohi/nexus/commit/62dc5c80013fdbc5854cb6eb1f84f8cd4f880034))
* **indexer:** DeadLetterQueueの既存エントリ更新とエラー処理を改善 ([66345cd](https://github.com/yohi/nexus/commit/66345cd782896d62b2601873ef0f8894f7e2ff4c))
* **indexer:** DLQ上限超過時に永続エントリも削除 ([98339f5](https://github.com/yohi/nexus/commit/98339f5643810bef162fe79936aaa8b2d1cc3e3a))
* **indexer:** orphan GCで空の親ディレクトリを削除 ([d838617](https://github.com/yohi/nexus/commit/d838617f93d0a73d8e2ce14497e006074dc8687b))
* **indexer:** remove infinite recursion in DeadLetterQueue.trimToCapacity ([8b6d3ab](https://github.com/yohi/nexus/commit/8b6d3abeb13733389dc1581cb215ab0abef962f3))
* **indexer:** simplify backpressure states and add threshold validation ([49cc760](https://github.com/yohi/nexus/commit/49cc760f08ad11327c988f0e8b6483acbae6f54f))
* **indexer:** wire production path for full scan and state reset ([7e02870](https://github.com/yohi/nexus/commit/7e02870246c27e037e30cdc0a896b878845cd9d0))
* **indexer:** イベントキューのエラーハンドリングを修正 ([413f531](https://github.com/yohi/nexus/commit/413f5314307bfabe5f5e5166e399c9a3e1b2f8d8))
* **indexer:** イベントキューのエラーメッセージシリアライズを改善 ([d009f44](https://github.com/yohi/nexus/commit/d009f44078e04288bc78c54a79e84db5bb08c7e9))
* **indexer:** イベントキューのエラーレポート改善と検索結果処理の簡略化 ([8f99646](https://github.com/yohi/nexus/commit/8f996466e4e6829650d6df8cb22af6aa6bb16d44))
* **indexer:** イベントキューのオーバーフロー処理を改善 ([8435e83](https://github.com/yohi/nexus/commit/8435e83dd51a75cd028e40a9ce667b4588481781))
* **indexer:** イベントキューのオーバーフロー処理を改善し、処理の堅牢性を向上 ([ac2d661](https://github.com/yohi/nexus/commit/ac2d661869c3bee0e7a5d33c8ea610ee7f0de662))
* **indexer:** インデクサーのイベントキューとパイプラインの非同期処理とクリーンアップを改善 ([34d3c3e](https://github.com/yohi/nexus/commit/34d3c3e91955777a648ee57520a4a6a14c93400d))
* **indexer:** オーファンノードGCの堅牢性向上 ([2fc3256](https://github.com/yohi/nexus/commit/2fc3256b907c334d094f59c1f2d8f034f9acf34f))
* **indexer:** クロスディレクトリrenameでMerkle木を再構築 ([fef1e56](https://github.com/yohi/nexus/commit/fef1e561c9d98e580987b886a2a5c5180021b41d))
* **indexer:** ファイルリネーム処理の堅牢化とストレージ最適化 ([a5cc27d](https://github.com/yohi/nexus/commit/a5cc27d9ac855ad45fb66329035a4a0e55c8b506))
* **indexer:** リカバリーループの競合状態とシャットダウン処理を改善 ([ce83764](https://github.com/yohi/nexus/commit/ce837645bdacbc0df364b1c51520fb45f0384a69))
* **languages:** GoとPythonの構文解析の堅牢性を向上 ([ffd7cb8](https://github.com/yohi/nexus/commit/ffd7cb8cc495150fd8c88422f996f85f2d9ffcd5))
* NOTICE ファイルを再生成し、依存関係のライセンス情報を追加 ([46b92fd](https://github.com/yohi/nexus/commit/46b92fddcedecbd47fdca3bdf57953e7ce508244))
* **plugins/languages/typescript:** TypeScript の宣言コンテンツ抽出を修正 ([62ff304](https://github.com/yohi/nexus/commit/62ff304ee9f429b2cdfb37bf816a564d4b74446a))
* **plugins/languages:** GoおよびPythonのコード解析ロジックを改善 ([78ca0f9](https://github.com/yohi/nexus/commit/78ca0f91671ee42d587f098ef53e5dc3dd974d6a))
* **plugins/languages:** GoとPythonの言語解析ロジックを改善 ([c4c169d](https://github.com/yohi/nexus/commit/c4c169dc28a6e30cb91398af5e7831b719970c49))
* **plugins/languages:** 言語パーサーでのインデックス検証と文字列・コメント処理を強化 ([f966e18](https://github.com/yohi/nexus/commit/f966e187482715a4816bc2eedb4f146bd6f38f98))
* **plugins/languages:** 言語パーサーのimport文および複数行宣言のパース処理を改善 ([9f9f3de](https://github.com/yohi/nexus/commit/9f9f3deab66c36dc2535a83c96bf208e5322d6a7))
* **plugins/python:** Python: マルチラインインポートとクラス宣言のパースを修正 ([d6605c5](https://github.com/yohi/nexus/commit/d6605c5035c90437fa025bbf90dfab4526656e70))
* **plugins/typescript:** 抽象メンバーおよび宣言ファイルのマッチングを修正 ([59d4eff](https://github.com/yohi/nexus/commit/59d4eff13e08d3ede900a05acd8ce443b8e30b54))
* **plugins:** GoおよびPythonのimport構文とコードブロック解析を改善 ([1952525](https://github.com/yohi/nexus/commit/1952525e53350fa4882a206189aaec1ed4b5bb1c))
* **python:** クラスメソッドと関数の識別ロジックを改善 ([484d984](https://github.com/yohi/nexus/commit/484d984d825997d9d53d5c68b4b2c4b140a5d134))
* refine hash logic and metadata storage types ([56c2294](https://github.com/yohi/nexus/commit/56c229495144f4da704ff93476dfa2ffdb74889a))
* **registry:** add try/catch to healthCheck ([d83fccf](https://github.com/yohi/nexus/commit/d83fccf74182162f432386b07350c2c6ce8d8e01))
* **search,indexer:** zombie prevention, state transitions, and path boundary issues ([39e5951](https://github.com/yohi/nexus/commit/39e59518dad0644d4419a9db0df8a0350158f9a4))
* **search:** grepごとにprocess controllerを生成 ([0d84d72](https://github.com/yohi/nexus/commit/0d84d722b8e527429eee63e13839385b63eb7f26))
* **search:** grepにabort signal伝播を追加 ([1974a7c](https://github.com/yohi/nexus/commit/1974a7cf39fa5c62e47e1d11d33f1a89dfd81a62))
* **search:** RipgrepEngineのタイムアウトとゾンビプロセス防止を改善 ([ad2c9cd](https://github.com/yohi/nexus/commit/ad2c9cd874633c52e4824a19d3f61b66f5b024b9))
* **search:** ripgrepのゾンビ化を防止 ([a0a8194](https://github.com/yohi/nexus/commit/a0a819437095d1529fd64563614a5b06e0221a5e))
* **search:** ripgrepのゾンビ化を防止 ([d651171](https://github.com/yohi/nexus/commit/d65117140c3ea2c89afad177ebe371a129bc263f))
* **server:** globパターンでの絶対パス拒否、エラーハンドリング改善 ([465be68](https://github.com/yohi/nexus/commit/465be682431804ba801631b62938b8ee35ebb2d9))
* **server:** index statusでDLQ件数を返す ([c79cce6](https://github.com/yohi/nexus/commit/c79cce69d6af8f81f0ce7c2dc68dd46d3692a1f1))
* **server:** initializeNexusRuntime のロールバックにおける await 漏れを修正 ([5a48b4d](https://github.com/yohi/nexus/commit/5a48b4d266610380b0efd68ef70bae48c17dcb8b))
* **server:** Phase 2 ビルド向けの型不整合を修正 ([4d5c5b7](https://github.com/yohi/nexus/commit/4d5c5b7775f4eaf8d81f945a2357f419ee9ebf8f))
* **server:** Phase 2 ビルド向けの型不整合を修正 ([ef2a2c4](https://github.com/yohi/nexus/commit/ef2a2c4943aa997c982e0cf86f48eac6abac0425))
* **server:** Phase 2 ビルド向けの型不整合を修正 ([a413847](https://github.com/yohi/nexus/commit/a4138472116b653deca611cae65e31fcc7ed507c))
* **server:** エラーメッセージのパス・トラバーサル脆弱性を修正し、シャットダウン時のエラー集約を改善 ([2c6bda7](https://github.com/yohi/nexus/commit/2c6bda7839c565808a3f23a8d6ad0a1b768ead77))
* **server:** パス・トラバーサル対策を強化 ([056fc37](https://github.com/yohi/nexus/commit/056fc37eb3258bce9c44843ff74735754d02a39e))
* **server:** パス・トラバーサル攻撃とシンボリックリンクの安全な処理 ([23176b2](https://github.com/yohi/nexus/commit/23176b2af40412c93b20f2a95a299bce54f97302))
* **storage, indexer:** vector store および chunker のバリデーション強化とコンパクションロジック調整 ([434901b](https://github.com/yohi/nexus/commit/434901bd7dedf99b596e80633dd33b3d53fad955))
* **storage:** InMemoryMetadataStore の renamePath の親パス計算と非存在ソースパスの処理を改善 ([e3bd84a](https://github.com/yohi/nexus/commit/e3bd84a7e6771368acbc3956f006dc628d0b9e68))
* **storage:** renameFilePath のパス同一条件とテストを修正 ([bd56078](https://github.com/yohi/nexus/commit/bd5607892b961316269218c1ffe5a7d1e3d4f232))
* **storage:** renameFilePath の存在チェックと競合処理を改善 ([2fb23b5](https://github.com/yohi/nexus/commit/2fb23b5c3429f8879dbf40950f84f74bf9e27e05))
* **storage:** renamePathがノードのisDirectoryプロパティを保持するように修正 ([bb8b0fd](https://github.com/yohi/nexus/commit/bb8b0fd6b24e9f28bd4e375aea3d99dcdf9b5bc0))
* **storage:** scheduleIdleCompaction の戻り値型を NodeJS.Timeout に修正 ([2ec9768](https://github.com/yohi/nexus/commit/2ec976824cfa1bda5238a14bc3e0132bc725b510))
* **storage:** ファイルパスIDの置換処理を `replaceAll` に修正 ([3492a52](https://github.com/yohi/nexus/commit/3492a52b8800ff32f79f539a0c8ef40feb4d27d2))
* **storage:** ファイルパスが同じ場合は変更しない ([874f67b](https://github.com/yohi/nexus/commit/874f67b1a85c92722c1344a6088d2c141e969c72))
* **stress:** ブランチ切り替えウォッチャー負荷テストの堅牢性と精度を向上 ([8aad23d](https://github.com/yohi/nexus/commit/8aad23d7c38e2a8abc7c436953af14df9bf6b31e))
* **tests:** クラッシュリカバリテストの堅牢性を向上 ([3ef07f8](https://github.com/yohi/nexus/commit/3ef07f85425765aaca2e17f396f7117acc95c156))
* **test:** 最終検証後のstress整合性を調整 ([99647d8](https://github.com/yohi/nexus/commit/99647d8e6dc620db1228f532382c6c5335301475))
* **transport:** セッション削除処理を安全化、stressテストのエラー集約を改善 ([cd68dcd](https://github.com/yohi/nexus/commit/cd68dcd7a70ba12847deef8879ac9d5fe5a44eaa))
* **typescript-plugin:** 行範囲計算の精度向上と匿名エクスポートの検出 ([61a1b5d](https://github.com/yohi/nexus/commit/61a1b5dedafbb3173a1b339a63d489a0789884bd))
* **typescript:** export const 変数宣言の開始位置と内容の抽出を修正 ([836fc25](https://github.com/yohi/nexus/commit/836fc2587b651784c7ad8f2781763842600de517))
* **typescript:** export const文での複数宣言を正しくパース ([29b5106](https://github.com/yohi/nexus/commit/29b510657dfb334e83b42a51b246ca4639a459db))
* update runtime test mock and mark plan as complete ([f627ff4](https://github.com/yohi/nexus/commit/f627ff4557440fee736a371e76acc1bf1f03781a))
* **vector-store:** ファイルパスリネーム時に宛先パスの既存データをクリア ([78278ae](https://github.com/yohi/nexus/commit/78278ae729e0a7098412d1249614bd80ad4b91c3))
* **watcher:** remove redundant full scan notification and fix syntax error ([f142479](https://github.com/yohi/nexus/commit/f142479f8e658c38c2f1f478b059aa20cc06cd37))
* インデクサーのチャンキングとベクトルストアのデータ整合性を強化 ([680896e](https://github.com/yohi/nexus/commit/680896e3a714575f45b8f2978081b69145b9b089))
* サーバーセッション処理の堅牢化とストレス時テストの安定化 ([2ddc5f6](https://github.com/yohi/nexus/commit/2ddc5f6ffca36cfa4cca1a6fa4aa8f85dc4135c3))
* サーバーのセキュアクローズとテストパス正規化 ([19c50dd](https://github.com/yohi/nexus/commit/19c50dd2eaaace233dfb14459d41aee9d0d12696))
* パッケージエクスポートパスの修正とCI手順の改善 ([5e10035](https://github.com/yohi/nexus/commit/5e10035ce5aa27ff005105f2fbf61f412ade3d56))
* 自身のパッケージをライセンスチェック対象から除外 ([5b0f238](https://github.com/yohi/nexus/commit/5b0f238842dcd99b2e3a5ee13ce3d6b71b8c928e))


### Performance Improvements

* **sqlite-batched:** バッチ処理ベンチマークの計測精度とドキュメントを改善 ([a28e85f](https://github.com/yohi/nexus/commit/a28e85fee9937610d417ed73f3f9bc2f5156088b))
