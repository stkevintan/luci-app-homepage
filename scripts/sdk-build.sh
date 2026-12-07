#!/usr/bin/env bash
set -euo pipefail

PKG_FORMAT="${PKG_FORMAT:?PKG_FORMAT must be ipk or apk}"
MAKE_VERSION_ARGS="${MAKE_VERSION_ARGS:-}"

cd /builder
if [ ! -x ./scripts/feeds ]; then
	if [ -x /builder/setup.sh ]; then
		/builder/setup.sh
	else
		echo "ERROR: ./scripts/feeds not found and /builder/setup.sh missing" >&2
		exit 1
	fi
fi

mkdir -p /builder/package/luci-app-homepage
tar -C /src -cf - . | tar -C /builder/package/luci-app-homepage --no-same-owner -xf -

./scripts/feeds update base packages luci
./scripts/feeds install -p luci luci-base
./scripts/feeds install -p packages csstidy

cat > .config <<'EOF'
CONFIG_ALL=n
CONFIG_ALL_KMODS=n
CONFIG_ALL_NONSHARED=n
CONFIG_PACKAGE_luci-base=m
CONFIG_LUCI_LANG_zh_Hans=y
CONFIG_PACKAGE_luci-app-homepage=m
CONFIG_PACKAGE_luci-i18n-homepage-zh-cn=m
EOF

make defconfig

# shellcheck disable=SC2086
make package/luci-app-homepage/compile -j"$(nproc)" V=s ${MAKE_VERSION_ARGS}

APK_BIN="$(pwd)/staging_dir/host/bin/apk"
bash /builder/package/luci-app-homepage/scripts/verify-packages.sh "${PKG_FORMAT}" bin/packages "${APK_BIN}"

find bin/packages -type f \( -name "luci-app-homepage*.${PKG_FORMAT}" -o -name "luci-i18n-homepage-zh-cn*.${PKG_FORMAT}" \) -exec cp -v {} /out/ \;
