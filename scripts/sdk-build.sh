#!/usr/bin/env bash
set -euo pipefail

PKG_FORMAT="${PKG_FORMAT:?PKG_FORMAT must be ipk or apk}"
RELEASE_VERSION="${RELEASE_VERSION:-}"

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

# Inject release version only into luci-app-homepage's own Makefile (never via top-level
# make PKG_VERSION=..., which overrides PKG_VERSION in dependency packages like lua/libnl-tiny).
if [ -n "${RELEASE_VERSION}" ]; then
	if [[ ! "${RELEASE_VERSION}" =~ ^[0-9A-Za-z._+-]+$ ]]; then
		echo "ERROR: invalid RELEASE_VERSION: ${RELEASE_VERSION}" >&2
		exit 1
	fi
	awk -v ver="${RELEASE_VERSION}" '
		/^include / && !done {
			print "PKG_VERSION:=" ver
			print "PKG_RELEASE:=1"
			print "PKG_PO_VERSION:=" ver "-r1"
			done = 1
		}
		{ print }
	' /builder/package/luci-app-homepage/Makefile > /builder/package/luci-app-homepage/Makefile.tmp
	mv /builder/package/luci-app-homepage/Makefile.tmp /builder/package/luci-app-homepage/Makefile
fi

# Use GitHub mirrors for OpenWrt feeds to avoid slow/rate-limited git.openwrt.org clones in CI
if [ -f feeds.conf.default ]; then
	sed -i -E 's;git\.openwrt\.org/(feed|project|openwrt);github.com/openwrt;g' feeds.conf.default
fi

./scripts/feeds update base luci
./scripts/feeds install -p luci luci-base

cat > .config <<'EOF'
# CONFIG_ALL is not set
# CONFIG_ALL_KMODS is not set
# CONFIG_ALL_NONSHARED is not set
CONFIG_PACKAGE_luci-base=m
CONFIG_LUCI_JSMIN=y
# Disable unused host minifiers (no .css/.lua/.ut under htdocs/luasrc/ucode)
# to avoid compiling python3/scons/csstidy/cmake/ucode host toolchains in CI.
# CONFIG_LUCI_CSSTIDY is not set
# CONFIG_LUCI_SRCDIET is not set
# CONFIG_LUCI_UTMIN is not set
CONFIG_LUCI_LANG_zh_Hans=y
CONFIG_PACKAGE_luci-app-homepage=m
CONFIG_PACKAGE_luci-i18n-homepage-zh-cn=m
EOF

make defconfig

make package/luci-app-homepage/compile -j"$(nproc)" V=s

APK_BIN="$(pwd)/staging_dir/host/bin/apk"
bash /builder/package/luci-app-homepage/scripts/verify-packages.sh "${PKG_FORMAT}" bin/packages "${APK_BIN}"

find bin/packages -type f \( -name "luci-app-homepage*.${PKG_FORMAT}" -o -name "luci-i18n-homepage-zh-cn*.${PKG_FORMAT}" \) -exec cp -v {} /out/ \;

if [ -n "${RELEASE_VERSION}" ]; then
	for pkg in /out/*.${PKG_FORMAT}; do
		case "$(basename "$pkg")" in
			*"${RELEASE_VERSION}"*) ;;
			*)
				echo "ERROR: expected release version '${RELEASE_VERSION}' in package name: $(basename "$pkg")" >&2
				exit 1
				;;
		esac
	done
fi
