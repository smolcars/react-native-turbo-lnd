#Requires -Version 7.3
# Run in a new pwsh process. Use a new, short output path without spaces.
param([Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($OutputDirectory -match '[\s;]' -or (Test-Path -LiteralPath $OutputDirectory)) {
    throw 'Choose a new directory without whitespace or semicolons.'
}
$root = (New-Item -ItemType Directory -Path $OutputDirectory).FullName
$base = 'f885616e334e29c9b9f39acfd5dda2bf4d16f0eb'
$recovered = '59204092fec426d88ded288f0bf9c8dab86ae147'
$expected = '017fe449465e9d09e11de848ba8d59ed7a9da440c2f71b5cb9333fbf4348cfa7'
$ndk = Join-Path $env:ANDROID_HOME 'ndk\28.2.13676358\toolchains\llvm\prebuilt\windows-x86_64\bin'
$env:GOTOOLCHAIN = 'go1.25.3'
$env:GOBIN = "$root\tools"
$env:GOCACHE = "$root\cache"
$env:PATH = "$env:GOBIN;$env:PATH"
$proxy = [uri]::new((Resolve-Path "$PSScriptRoot\..\go-proxy").Path).AbsoluteUri
$env:GOPROXY = "$proxy,https://proxy.golang.org,direct"

Set-Location -LiteralPath $root
git init -q lnd
git -C lnd config core.autocrlf false
git -C lnd fetch --no-tags https://github.com/hsjoberg/lnd.git refs/tags/blixt-v0.9.0-recovered:refs/tags/blixt-v0.9.0-recovered refs/tags/blixt-v0.9.0-base:refs/tags/blixt-v0.9.0-base
git -C lnd fetch --no-tags https://github.com/lightningnetwork/lnd.git refs/tags/v0.20.0-beta:refs/tags/v0.20.0-beta refs/tags/v0.20.0-beta.rc4:refs/tags/v0.20.0-beta.rc4
if ((git -C lnd rev-parse 'blixt-v0.9.0-base^{commit}') -ne $base -or
    (git -C lnd rev-parse 'blixt-v0.9.0-recovered^{commit}') -ne $recovered) {
    throw 'Unexpected historical source tag.'
}
git -C lnd checkout -q --detach $base
git -C lnd diff "--output=$root\changes.patch" $base $recovered
git -C lnd apply --index "$root\changes.patch"
if ((git -C lnd write-tree) -ne (git -C lnd rev-parse "$recovered^{tree}")) {
    throw 'Recovered source tree mismatch.'
}

go build -o paths.exe "$PSScriptRoot\paths.go"
go install github.com/hsjoberg/falafel@v0.0.0-cshared6
go install golang.org/x/tools/cmd/goimports@v0.1.7
$env:BLIXT_ORIGINAL_GOROOT = 'C:\Program Files\Go'
# These source prefixes are already embedded in the published Go line table.
$env:BLIXT_PATH_MAP = "$root\lnd=>C:\Users\CocoT1\Projects\lnd_use-this-one;$(go env GOROOT)=>$env:BLIXT_ORIGINAL_GOROOT;$(go env GOMODCACHE)=>C:\Users\CocoT1\go\pkg\mod"
Set-Location -LiteralPath "$root\lnd\mobile"
$env:SUBSERVER_PREFIX = '1'
$env:MSYS2_ARG_CONV_EXCL = '*'
# Native protoc needs a Windows plugin path instead of MSYS2's /c/... path.
$generator = (Get-Content -Raw gen_bindings.sh).Replace('falafel=$(which falafel)', 'falafel=' + "$root/tools/falafel.exe".Replace('\', '/'))
Set-Content -NoNewline -Path "$root/generate.sh" -Value $generator
bash -e "$root/generate.sh" v0.0.0-cshared6
bash -ec 'sed -i "s/^package lndmobile/package main/" ./*_generated.go'
Set-Location -LiteralPath "$root\lnd"
$env:GOOS = 'android'
$env:GOARCH = 'arm64'
$env:CGO_ENABLED = '1'
$env:CC = "$ndk\aarch64-linux-android35-clang.cmd"
$tags = 'mobile dev autopilotrpc chainrpc invoicesrpc neutrinorpc peersrpc routerrpc signrpc verrpc walletrpc watchtowerrpc wtclientrpc'
$version = git describe --tags --match v0.20.0-beta --abbrev=9 --dirty
$ldflags = " -s -w -buildid= -X github.com/lightningnetwork/lnd/build.Commit=$version"
go build "-toolexec=$root\paths.exe" -buildmode=c-shared "-tags=$tags" "-ldflags=$ldflags" -o mobile/build/cgo/android/arm64-v8a/liblnd.so ./mobile
& "$ndk\llvm-strip.exe" --strip-unneeded -o "$root\liblnd.so" mobile/build/cgo/android/arm64-v8a/liblnd.so
$actual = (Get-FileHash -Algorithm SHA256 "$root\liblnd.so").Hash
if ($actual -ne $expected) { throw "Different arm64 liblnd.so SHA-256 $actual" }
Write-Output "Verified arm64 liblnd.so SHA-256 $actual"
