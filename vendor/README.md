# Vendored spreadsheet parser

`xlsx-0.20.3.tgz` is the unmodified SheetJS Community Edition 0.20.3 package downloaded from:

https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz

Official installation guidance: https://docs.sheetjs.com/docs/getting-started/installation/nodejs/

It is vendored because the npm registry's `xlsx` package is not the current official distribution and some npm policies disallow remote-tarball dependencies. `package-lock.json` records its integrity. The archive includes SheetJS’s license and notices. Do not replace it with the older npm-registry package when updating dependencies.
