# Changelog

## [0.3.0](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.2.0...finance-manager-v0.3.0) (2026-12-16)


### Features

* **api:** improve loan and payment endpoints ([20fd9d5](https://github.com/KrlozMedina/finance-manager/commit/20fd9d58f24246eb8cfcae3668976fc65cef14d0))
* **budgets:** add recurring budget generation ([7c3cd4b](https://github.com/KrlozMedina/finance-manager/commit/7c3cd4bf0eb431650744ef0549218f0b9f56ddbf))
* **budgets:** implement budget management ([3c94910](https://github.com/KrlozMedina/finance-manager/commit/3c9491000396b7eeeaf1b8973655bb00f7f4f4da))
* **budgets:** improve budget management ([4584a03](https://github.com/KrlozMedina/finance-manager/commit/4584a033fc964fb9e4ca29477f3b4d7bf7548084))
* **categories:** complete category management ([08a8648](https://github.com/KrlozMedina/finance-manager/commit/08a8648dfabb4bf1ac3134b61d5a3ebcb9cd983c))
* improve dashboard and refactor transaction services ([a7476b5](https://github.com/KrlozMedina/finance-manager/commit/a7476b51969883f1fb19303f916812b72e5305e6))
* **loans:** categorize repayments as financial obligations ([b59b8f0](https://github.com/KrlozMedina/finance-manager/commit/b59b8f08506747795886a369ca7162ebce2c11c6))
* **loans:** completar gestión de préstamos ([7c443df](https://github.com/KrlozMedina/finance-manager/commit/7c443dfb569da34d57c118c0bd6d63a49fe31e56))
* **loans:** implement loan management and repayment schedules ([ee98133](https://github.com/KrlozMedina/finance-manager/commit/ee98133bb2bf90f85f0fabb37360d850afb31bb1))
* **loans:** support additional charges and budget synchronization ([493cd15](https://github.com/KrlozMedina/finance-manager/commit/493cd15bd4f635b587e82c1954d258c8648c51b6))
* standardize UI components and responsive forms ([bc8311a](https://github.com/KrlozMedina/finance-manager/commit/bc8311af9d1f84e1f1cfeb3f6ea39ec27acc87cb))
* **transactions:** implement financial transaction reversal ([4818b47](https://github.com/KrlozMedina/finance-manager/commit/4818b47e0c28631f97e98502ec1a32d4c70898ac))
* **ui:** improve loan and payment forms ([d2a5c53](https://github.com/KrlozMedina/finance-manager/commit/d2a5c5312c676a0f4f734481e5e6ff5308a1af81))


### Bug Fixes

* **accounts:** initialize database connection before queries ([986fdf2](https://github.com/KrlozMedina/finance-manager/commit/986fdf2413b1b015846ecf3ae83906c379c43f0d))
* correct account decimals, currency selector and workspace invitations ([b275381](https://github.com/KrlozMedina/finance-manager/commit/b2753813babc27ffc32777d71d6de1ce27d3cd24))
* release account and workspace corrections ([33de621](https://github.com/KrlozMedina/finance-manager/commit/33de62125c5fa8f72f44c2ab0481e51609620027))
* **release:** separate development and production manifests ([e403a8c](https://github.com/KrlozMedina/finance-manager/commit/e403a8ce287e90a2700d758cc607a3f4991b614a))
* **transactions:** normalize dates to Bogota timezone ([6c0ea86](https://github.com/KrlozMedina/finance-manager/commit/6c0ea86906e9bc64f43fd830b983936bd734de29))
* **ui:** align component styles with theme tokens ([7b3b85b](https://github.com/KrlozMedina/finance-manager/commit/7b3b85b2f69e57a660e908f884fed3699818b181))
* **ui:** improve responsive layouts and workspace selectors ([09d34a8](https://github.com/KrlozMedina/finance-manager/commit/09d34a8461a0f85bec2dcb0eb1170b7dc99b7d25))

## [0.3.0-beta.7](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta.6...finance-manager-v0.3.0-beta.7) (2026-12-16)
## [0.2.0](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta.6...finance-manager-v0.2.0) (2026-12-16)


### Features

* **accounts:** implement account management API ([ccdb0d5](https://github.com/KrlozMedina/finance-manager/commit/ccdb0d570d0fb65023058b2cda992ffaa7562929))
* add account data model ([27f9ee9](https://github.com/KrlozMedina/finance-manager/commit/27f9ee9ed8840d451c3d2daf2bbcda2c04beecfe))
* add active workspace context service ([ff20530](https://github.com/KrlozMedina/finance-manager/commit/ff20530b6e6f6eb7ad0d61a2d3667d5c273ffac7))
* add budget data model ([968f14f](https://github.com/KrlozMedina/finance-manager/commit/968f14f9944ac57edcebf2324d8a3429c19b6925))
* add category data model ([3ec9180](https://github.com/KrlozMedina/finance-manager/commit/3ec918050405a4153de01d2fa6a1b3761f174672))
* add ledger entry data model ([880460d](https://github.com/KrlozMedina/finance-manager/commit/880460d2c36a93a123d0a9d68f7dc866ff3951a9))
* add loan data model ([1d841fb](https://github.com/KrlozMedina/finance-manager/commit/1d841fb10481a09a316f7f7229fd225a1dd1975b))
* add loan payment data model ([71a1ca5](https://github.com/KrlozMedina/finance-manager/commit/71a1ca5cf2f5cb832cbe8c3c8bea98438eac0f70))
* add loan schedule data model ([1727fb5](https://github.com/KrlozMedina/finance-manager/commit/1727fb5249bdde1e3971dc24f59535624374c80a))
* add login page and protect dashboard routes ([c5cc91f](https://github.com/KrlozMedina/finance-manager/commit/c5cc91fe7997323a55124c9f0137a49024d4b18a))
* add recurring rule data model ([622e949](https://github.com/KrlozMedina/finance-manager/commit/622e949f15488f733c10833b984ab81cde590078))
* add shared workspace creation ([68ffa93](https://github.com/KrlozMedina/finance-manager/commit/68ffa9325f753da5887f43c03e8e653fe6458ec3))
* add transaction data model ([ff29e09](https://github.com/KrlozMedina/finance-manager/commit/ff29e09ecdcde6585b863d0171f715020209edde))
* add workspace data model ([ef13008](https://github.com/KrlozMedina/finance-manager/commit/ef1300854fc86198292970f49d6f231affb8e627))
* add workspace listing API ([8547a15](https://github.com/KrlozMedina/finance-manager/commit/8547a15b62d0538949fa27ab38d79543af41ed55))
* add workspace members listing API ([5739b7f](https://github.com/KrlozMedina/finance-manager/commit/5739b7fdcc11aa1db34862bc118d7b064b50098c))
* add workspace membership model ([660f9cb](https://github.com/KrlozMedina/finance-manager/commit/660f9cb05f125b9042599325fc084ac94efa3042))
* **categories:** implement category management and permissions ([ee05157](https://github.com/KrlozMedina/finance-manager/commit/ee05157d1792d3784a3fe537415a86bdcb6b9bd5))
* complete workspace management and permissions ([f0acbb6](https://github.com/KrlozMedina/finance-manager/commit/f0acbb66988331381c3cab792f1d7b4fe3fc0a6c))
* complete workspace management and permissions ([6cfe627](https://github.com/KrlozMedina/finance-manager/commit/6cfe627d09b5b22bc9ec10c79a233a38afd95b66))
* **dashboard:** implement financial overview and workspace integration ([90b0de4](https://github.com/KrlozMedina/finance-manager/commit/90b0de4e5c71b225810b75c4558398b7576c9fde))
* **dashboard:** implement financial overview and workspace integration ([e789cb9](https://github.com/KrlozMedina/finance-manager/commit/e789cb96821310c65831d31c20a9bba82517cb2d))
* enforce one personal workspace per user ([7deda4a](https://github.com/KrlozMedina/finance-manager/commit/7deda4aa02620566ddf4cb50ef90b72c1ff0c7ff))
* finalize initial finance manager implementation ([6e9177a](https://github.com/KrlozMedina/finance-manager/commit/6e9177a033a1d73b619703a664d3b9b1ea21efb7))
* implement account and transaction management ([a2b22c2](https://github.com/KrlozMedina/finance-manager/commit/a2b22c2a9006f8eb904fe7abfd72d8f179aa033c))
* implement active workspace selection ([e6ac36a](https://github.com/KrlozMedina/finance-manager/commit/e6ac36a18e47f1df84672ad42658f73a5487c0c5))
* implement Google authentication and user persistence ([ac157a7](https://github.com/KrlozMedina/finance-manager/commit/ac157a79a72cd0a5b04c6864cdfaeb1eacb0bdfa))
* implement transaction soft delete and update documentation ([ec1d7d1](https://github.com/KrlozMedina/finance-manager/commit/ec1d7d1acb4ef428340f221bb514cf49eccf81d9))
* implement workspace authorization and protected API ([9812724](https://github.com/KrlozMedina/finance-manager/commit/98127240c074c6fceee86bb6fdf6cbf813d024a3))
* implement workspace invitations and acceptance ([39331f7](https://github.com/KrlozMedina/finance-manager/commit/39331f74323f56a6f20e6aa7c0f98eb78483c637))
* provision personal workspace on Google signup ([4fbea5a](https://github.com/KrlozMedina/finance-manager/commit/4fbea5ac9ac26126c069ca58086cfa741a70ed0a))
* **transactions:** implement transaction lifecycle management ([7a9208a](https://github.com/KrlozMedina/finance-manager/commit/7a9208a437156d338db3d0bae692db5e88edbcc5))


### Bug Fixes

* **release:** separate development and production manifests ([e403a8c](https://github.com/KrlozMedina/finance-manager/commit/e403a8ce287e90a2700d758cc607a3f4991b614a))
* release account and workspace corrections ([33de621](https://github.com/KrlozMedina/finance-manager/commit/33de62125c5fa8f72f44c2ab0481e51609620027))
* **transactions:** correct transaction visibility filters ([f4ce70c](https://github.com/KrlozMedina/finance-manager/commit/f4ce70c9164e219204751db861decd641106a35b))


### Miscellaneous Chores

* prepare stable release 0.2.0 ([af7ba4c](https://github.com/KrlozMedina/finance-manager/commit/af7ba4c5ee2d78e852f88d6099dd119489226f83))

## [0.3.0-beta.6](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta.5...finance-manager-v0.3.0-beta.6) (2026-12-16)


### Bug Fixes

* **ui:** improve responsive layouts and workspace selectors ([09d34a8](https://github.com/KrlozMedina/finance-manager/commit/09d34a8461a0f85bec2dcb0eb1170b7dc99b7d25))

## [0.3.0-beta.5](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta.4...finance-manager-v0.3.0-beta.5) (2026-12-16)


### Bug Fixes

* **accounts:** initialize database connection before queries ([986fdf2](https://github.com/KrlozMedina/finance-manager/commit/986fdf2413b1b015846ecf3ae83906c379c43f0d))

## [0.3.0-beta.4](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta.3...finance-manager-v0.3.0-beta.4) (2026-12-16)


### Features

* **api:** improve loan and payment endpoints ([20fd9d5](https://github.com/KrlozMedina/finance-manager/commit/20fd9d58f24246eb8cfcae3668976fc65cef14d0))
* **budgets:** add recurring budget generation ([7c3cd4b](https://github.com/KrlozMedina/finance-manager/commit/7c3cd4bf0eb431650744ef0549218f0b9f56ddbf))
* **budgets:** implement budget management ([3c94910](https://github.com/KrlozMedina/finance-manager/commit/3c9491000396b7eeeaf1b8973655bb00f7f4f4da))
* **budgets:** improve budget management ([4584a03](https://github.com/KrlozMedina/finance-manager/commit/4584a033fc964fb9e4ca29477f3b4d7bf7548084))
* **loans:** categorize repayments as financial obligations ([b59b8f0](https://github.com/KrlozMedina/finance-manager/commit/b59b8f08506747795886a369ca7162ebce2c11c6))
* **loans:** completar gestión de préstamos ([7c443df](https://github.com/KrlozMedina/finance-manager/commit/7c443dfb569da34d57c118c0bd6d63a49fe31e56))
* **loans:** support additional charges and budget synchronization ([493cd15](https://github.com/KrlozMedina/finance-manager/commit/493cd15bd4f635b587e82c1954d258c8648c51b6))
* **transactions:** implement financial transaction reversal ([4818b47](https://github.com/KrlozMedina/finance-manager/commit/4818b47e0c28631f97e98502ec1a32d4c70898ac))
* **ui:** improve loan and payment forms ([d2a5c53](https://github.com/KrlozMedina/finance-manager/commit/d2a5c5312c676a0f4f734481e5e6ff5308a1af81))


### Bug Fixes

* **transactions:** normalize dates to Bogota timezone ([6c0ea86](https://github.com/KrlozMedina/finance-manager/commit/6c0ea86906e9bc64f43fd830b983936bd734de29))
* **ui:** align component styles with theme tokens ([7b3b85b](https://github.com/KrlozMedina/finance-manager/commit/7b3b85b2f69e57a660e908f884fed3699818b181))

## [0.3.0-beta.3](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta.2...finance-manager-v0.3.0-beta.3) (2026-12-12)


### Features

* **loans:** implement loan management and repayment schedules ([ee98133](https://github.com/KrlozMedina/finance-manager/commit/ee98133bb2bf90f85f0fabb37360d850afb31bb1))

## [0.3.0-beta.2](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta.1...finance-manager-v0.3.0-beta.2) (2026-12-07)


### Features

* **categories:** complete category management ([08a8648](https://github.com/KrlozMedina/finance-manager/commit/08a8648dfabb4bf1ac3134b61d5a3ebcb9cd983c))

## [0.3.0-beta.1](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.3.0-beta...finance-manager-v0.3.0-beta.1) (2026-12-06)


### Features

* standardize UI components and responsive forms ([bc8311a](https://github.com/KrlozMedina/finance-manager/commit/bc8311af9d1f84e1f1cfeb3f6ea39ec27acc87cb))

## [0.3.0-beta](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.2.1...finance-manager-v0.3.0-beta) (2026-12-06)


### Features

* improve dashboard and refactor transaction services ([a7476b5](https://github.com/KrlozMedina/finance-manager/commit/a7476b51969883f1fb19303f916812b72e5305e6))

## [0.2.1](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.2.0...finance-manager-v0.2.1) (2026-12-02)


### Bug Fixes

* release account and workspace corrections ([33de621](https://github.com/KrlozMedina/finance-manager/commit/33de62125c5fa8f72f44c2ab0481e51609620027))

## [0.2.0](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.2.0-beta.1...finance-manager-v0.2.0) (2026-12-01)


### Miscellaneous Chores

* prepare stable release 0.2.0 ([af7ba4c](https://github.com/KrlozMedina/finance-manager/commit/af7ba4c5ee2d78e852f88d6099dd119489226f83))

## [0.2.0-beta.1](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.2.0-beta...finance-manager-v0.2.0-beta.1) (2026-12-01)


### Features

* finalize initial finance manager implementation ([6e9177a](https://github.com/KrlozMedina/finance-manager/commit/6e9177a033a1d73b619703a664d3b9b1ea21efb7))

## [0.2.0-beta](https://github.com/KrlozMedina/finance-manager/compare/finance-manager-v0.1.0...finance-manager-v0.2.0-beta) (2026-11-28)


### Features

* **accounts:** implement account management API ([ccdb0d5](https://github.com/KrlozMedina/finance-manager/commit/ccdb0d570d0fb65023058b2cda992ffaa7562929))
* add account data model ([27f9ee9](https://github.com/KrlozMedina/finance-manager/commit/27f9ee9ed8840d451c3d2daf2bbcda2c04beecfe))
* add active workspace context service ([ff20530](https://github.com/KrlozMedina/finance-manager/commit/ff20530b6e6f6eb7ad0d61a2d3667d5c273ffac7))
* add budget data model ([968f14f](https://github.com/KrlozMedina/finance-manager/commit/968f14f9944ac57edcebf2324d8a3429c19b6925))
* add category data model ([3ec9180](https://github.com/KrlozMedina/finance-manager/commit/3ec918050405a4153de01d2fa6a1b3761f174672))
* add ledger entry data model ([880460d](https://github.com/KrlozMedina/finance-manager/commit/880460d2c36a93a123d0a9d68f7dc866ff3951a9))
* add loan data model ([1d841fb](https://github.com/KrlozMedina/finance-manager/commit/1d841fb10481a09a316f7f7229fd225a1dd1975b))
* add loan payment data model ([71a1ca5](https://github.com/KrlozMedina/finance-manager/commit/71a1ca5cf2f5cb832cbe8c3c8bea98438eac0f70))
* add loan schedule data model ([1727fb5](https://github.com/KrlozMedina/finance-manager/commit/1727fb5249bdde1e3971dc24f59535624374c80a))
* add login page and protect dashboard routes ([c5cc91f](https://github.com/KrlozMedina/finance-manager/commit/c5cc91fe7997323a55124c9f0137a49024d4b18a))
* add recurring rule data model ([622e949](https://github.com/KrlozMedina/finance-manager/commit/622e949f15488f733c10833b984ab81cde590078))
* add shared workspace creation ([68ffa93](https://github.com/KrlozMedina/finance-manager/commit/68ffa9325f753da5887f43c03e8e653fe6458ec3))
* add transaction data model ([ff29e09](https://github.com/KrlozMedina/finance-manager/commit/ff29e09ecdcde6585b863d0171f715020209edde))
* add workspace data model ([ef13008](https://github.com/KrlozMedina/finance-manager/commit/ef1300854fc86198292970f49d6f231affb8e627))
* add workspace listing API ([8547a15](https://github.com/KrlozMedina/finance-manager/commit/8547a15b62d0538949fa27ab38d79543af41ed55))
* add workspace members listing API ([5739b7f](https://github.com/KrlozMedina/finance-manager/commit/5739b7fdcc11aa1db34862bc118d7b064b50098c))
* add workspace membership model ([660f9cb](https://github.com/KrlozMedina/finance-manager/commit/660f9cb05f125b9042599325fc084ac94efa3042))
* **categories:** implement category management and permissions ([ee05157](https://github.com/KrlozMedina/finance-manager/commit/ee05157d1792d3784a3fe537415a86bdcb6b9bd5))
* complete workspace management and permissions ([f0acbb6](https://github.com/KrlozMedina/finance-manager/commit/f0acbb66988331381c3cab792f1d7b4fe3fc0a6c))
* complete workspace management and permissions ([6cfe627](https://github.com/KrlozMedina/finance-manager/commit/6cfe627d09b5b22bc9ec10c79a233a38afd95b66))
* **dashboard:** implement financial overview and workspace integration ([90b0de4](https://github.com/KrlozMedina/finance-manager/commit/90b0de4e5c71b225810b75c4558398b7576c9fde))
* **dashboard:** implement financial overview and workspace integration ([e789cb9](https://github.com/KrlozMedina/finance-manager/commit/e789cb96821310c65831d31c20a9bba82517cb2d))
* enforce one personal workspace per user ([7deda4a](https://github.com/KrlozMedina/finance-manager/commit/7deda4aa02620566ddf4cb50ef90b72c1ff0c7ff))
* implement account and transaction management ([a2b22c2](https://github.com/KrlozMedina/finance-manager/commit/a2b22c2a9006f8eb904fe7abfd72d8f179aa033c))
* implement active workspace selection ([e6ac36a](https://github.com/KrlozMedina/finance-manager/commit/e6ac36a18e47f1df84672ad42658f73a5487c0c5))
* implement Google authentication and user persistence ([ac157a7](https://github.com/KrlozMedina/finance-manager/commit/ac157a79a72cd0a5b04c6864cdfaeb1eacb0bdfa))
* implement transaction soft delete and update documentation ([ec1d7d1](https://github.com/KrlozMedina/finance-manager/commit/ec1d7d1acb4ef428340f221bb514cf49eccf81d9))
* implement workspace authorization and protected API ([9812724](https://github.com/KrlozMedina/finance-manager/commit/98127240c074c6fceee86bb6fdf6cbf813d024a3))
* implement workspace invitations and acceptance ([39331f7](https://github.com/KrlozMedina/finance-manager/commit/39331f74323f56a6f20e6aa7c0f98eb78483c637))
* provision personal workspace on Google signup ([4fbea5a](https://github.com/KrlozMedina/finance-manager/commit/4fbea5ac9ac26126c069ca58086cfa741a70ed0a))
* **transactions:** implement transaction lifecycle management ([7a9208a](https://github.com/KrlozMedina/finance-manager/commit/7a9208a437156d338db3d0bae692db5e88edbcc5))


### Bug Fixes

* **transactions:** correct transaction visibility filters ([f4ce70c](https://github.com/KrlozMedina/finance-manager/commit/f4ce70c9164e219204751db861decd641106a35b))
