#!/usr/bin/env bash
set -euo pipefail

FORMAT="${1:?Usage: verify-packages.sh <ipk|apk> <bin-packages-dir> [apk-bin]}"
PKG_DIR="${2:?Usage: verify-packages.sh <ipk|apk> <bin-packages-dir> [apk-bin]}"
APK_BIN="${3:-apk}"

find_one() {
	local pattern="$1"
	local matches=()
	while IFS= read -r -d '' f; do
		matches+=("$f")
	done < <(find "$PKG_DIR" -type f -name "$pattern" -print0 | sort -z)

	if [ "${#matches[@]}" -ne 1 ]; then
		echo "ERROR: expected exactly 1 file matching '$pattern' under '$PKG_DIR', found ${#matches[@]}:" >&2
		printf '  %s\n' "${matches[@]}" >&2
		exit 1
	fi
	printf '%s\n' "${matches[0]}"
}

assert_grep() {
	local file="$1"
	local pattern="$2"
	local desc="$3"
	if ! grep -Eq -- "$pattern" "$file"; then
		echo "ERROR: check failed ($desc): pattern '$pattern' not found in $file" >&2
		exit 1
	fi
}

MAIN_PKG="$(find_one "luci-app-homepage*.${FORMAT}")"
I18N_PKG="$(find_one "luci-i18n-homepage-zh-cn*.${FORMAT}")"

echo "Verifying main package: $MAIN_PKG"
echo "Verifying i18n package: $I18N_PKG"

REQUIRED_FILES=(
	"etc/config/homepage"
	"etc/homepage/config.yaml"
	"etc/init.d/homepage"
	"etc/uci-defaults/50-luci-app-homepage"
	"usr/libexec/homepage-sync.uc"
	"usr/libexec/homepage-bing.sh"
	"usr/share/rpcd/ucode/homepage.uc"
	"usr/share/rpcd/acl.d/luci-app-homepage.json"
	"usr/share/luci/menu.d/luci-app-homepage.json"
	"usr/share/homepage/www/index.html"
	"usr/share/homepage/www/favicon.svg"
	"usr/share/homepage/www/app.js"
	"usr/share/homepage/www/app.css"
	"usr/share/homepage/www/yaml.js"
	"www/luci-static/resources/view/homepage/settings.js"
	"www/luci-static/resources/view/homepage/editor.js"
	"www/luci-static/resources/view/homepage/assets.js"
)

REQUIRED_EXECS=(
	"etc/init.d/homepage"
	"etc/uci-defaults/50-luci-app-homepage"
	"usr/libexec/homepage-sync.uc"
	"usr/libexec/homepage-bing.sh"
)

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

if [ "$FORMAT" = "ipk" ]; then
	mkdir -p "$TMP_DIR/main/outer" "$TMP_DIR/main/ctrl" "$TMP_DIR/main/data"
	tar -xzf "$MAIN_PKG" -C "$TMP_DIR/main/outer"
	tar -xzf "$TMP_DIR/main/outer/control.tar.gz" -C "$TMP_DIR/main/ctrl"
	tar -xzf "$TMP_DIR/main/outer/data.tar.gz" -C "$TMP_DIR/main/data"

	echo "--- control ---"
	cat "$TMP_DIR/main/ctrl/control"
	echo "--- conffiles ---"
	cat "$TMP_DIR/main/ctrl/conffiles"
	echo "--- postinst ---"
	cat "$TMP_DIR/main/ctrl/postinst"
	echo "--- postinst-pkg ---"
	cat "$TMP_DIR/main/ctrl/postinst-pkg"
	echo "--- prerm ---"
	cat "$TMP_DIR/main/ctrl/prerm"
	echo "--- prerm-pkg ---"
	cat "$TMP_DIR/main/ctrl/prerm-pkg"

	assert_grep "$TMP_DIR/main/ctrl/control" '^Package: luci-app-homepage$' 'main package name'
	assert_grep "$TMP_DIR/main/ctrl/control" '^Architecture: all$' 'main package arch=all'
	assert_grep "$TMP_DIR/main/ctrl/control" '^Maintainer: stkevintan <stkevintan@zju\.edu\.cn>$' 'main package maintainer'
	assert_grep "$TMP_DIR/main/ctrl/control" 'luci-base' 'depends on luci-base'
	assert_grep "$TMP_DIR/main/ctrl/control" 'uhttpd' 'depends on uhttpd'
	assert_grep "$TMP_DIR/main/ctrl/control" 'rpcd-mod-ucode' 'depends on rpcd-mod-ucode'
	assert_grep "$TMP_DIR/main/ctrl/control" 'cgi-io' 'depends on cgi-io'

	assert_grep "$TMP_DIR/main/ctrl/conffiles" '^/etc/config/homepage$' 'conffiles /etc/config/homepage'
	assert_grep "$TMP_DIR/main/ctrl/conffiles" '^/etc/homepage/config\.yaml$' 'conffiles /etc/homepage/config.yaml'
	if [ -n "$(sort "$TMP_DIR/main/ctrl/conffiles" | uniq -d)" ]; then
		echo "ERROR: duplicate entries in conffiles:" >&2
		cat "$TMP_DIR/main/ctrl/conffiles" >&2
		exit 1
	fi

	sh -n "$TMP_DIR/main/ctrl/postinst"
	sh -n "$TMP_DIR/main/ctrl/postinst-pkg"
	sh -n "$TMP_DIR/main/ctrl/prerm"
	sh -n "$TMP_DIR/main/ctrl/prerm-pkg"
	assert_grep "$TMP_DIR/main/ctrl/postinst" 'default_postinst' 'postinst calls default_postinst'
	assert_grep "$TMP_DIR/main/ctrl/postinst-pkg" 'rpcd reload' 'postinst-pkg reloads rpcd'
	assert_grep "$TMP_DIR/main/ctrl/prerm" 'default_prerm' 'prerm calls default_prerm'
	assert_grep "$TMP_DIR/main/ctrl/prerm-pkg" 'PKG_UPGRADE' 'prerm-pkg guards upgrade'

	for f in "${REQUIRED_FILES[@]}"; do
		if [ ! -f "$TMP_DIR/main/data/$f" ]; then
			echo "ERROR: missing file in main ipk: $f" >&2
			exit 1
		fi
	done
	for f in "${REQUIRED_EXECS[@]}"; do
		if [ ! -x "$TMP_DIR/main/data/$f" ]; then
			echo "ERROR: file is not executable in main ipk: $f" >&2
			exit 1
		fi
	done

	mkdir -p "$TMP_DIR/i18n/outer" "$TMP_DIR/i18n/ctrl" "$TMP_DIR/i18n/data"
	tar -xzf "$I18N_PKG" -C "$TMP_DIR/i18n/outer"
	tar -xzf "$TMP_DIR/i18n/outer/control.tar.gz" -C "$TMP_DIR/i18n/ctrl"
	tar -xzf "$TMP_DIR/i18n/outer/data.tar.gz" -C "$TMP_DIR/i18n/data"

	echo "--- i18n control ---"
	cat "$TMP_DIR/i18n/ctrl/control"

	assert_grep "$TMP_DIR/i18n/ctrl/control" '^Package: luci-i18n-homepage-zh-cn$' 'i18n package name'
	assert_grep "$TMP_DIR/i18n/ctrl/control" '^Architecture: all$' 'i18n package arch=all'
	assert_grep "$TMP_DIR/i18n/ctrl/control" 'luci-app-homepage' 'i18n depends on main'

	LMO="$TMP_DIR/i18n/data/usr/lib/lua/luci/i18n/homepage.zh-cn.lmo"
	if [ ! -s "$LMO" ]; then
		echo "ERROR: missing or empty .lmo file in i18n ipk: $LMO" >&2
		exit 1
	fi
	if [ ! -f "$TMP_DIR/i18n/data/etc/uci-defaults/luci-i18n-homepage-zh-cn" ]; then
		echo "ERROR: missing uci-defaults script in i18n ipk" >&2
		exit 1
	fi
	echo "Verified .lmo size: $(wc -c < "$LMO") bytes"

elif [ "$FORMAT" = "apk" ]; then
	"$APK_BIN" adbdump "$MAIN_PKG" > "$TMP_DIR/main.adb"
	"$APK_BIN" adbdump "$I18N_PKG" > "$TMP_DIR/i18n.adb"

	echo "--- main apk adbdump ---"
	cat "$TMP_DIR/main.adb"
	echo "--- i18n apk adbdump ---"
	cat "$TMP_DIR/i18n.adb"

	assert_grep "$TMP_DIR/main.adb" 'name:[[:space:]]*luci-app-homepage$' 'main apk name'
	assert_grep "$TMP_DIR/main.adb" 'arch:[[:space:]]*noarch$' 'main apk arch=noarch'
	assert_grep "$TMP_DIR/main.adb" 'maintainer:[[:space:]]*stkevintan <stkevintan@zju\.edu\.cn>$' 'main apk maintainer'
	assert_grep "$TMP_DIR/main.adb" 'luci-base' 'main apk depends on luci-base'
	assert_grep "$TMP_DIR/main.adb" 'uhttpd' 'main apk depends on uhttpd'
	assert_grep "$TMP_DIR/main.adb" 'rpcd-mod-ucode' 'main apk depends on rpcd-mod-ucode'
	assert_grep "$TMP_DIR/main.adb" 'cgi-io' 'main apk depends on cgi-io'
	assert_grep "$TMP_DIR/main.adb" 'post-install:' 'main apk has post-install script'
	assert_grep "$TMP_DIR/main.adb" 'pre-deinstall:' 'main apk has pre-deinstall script'
	assert_grep "$TMP_DIR/main.adb" 'default_postinst' 'main apk post-install calls default_postinst'
	assert_grep "$TMP_DIR/main.adb" 'PKG_UPGRADE' 'main apk pre-deinstall guards upgrade'

	for f in "${REQUIRED_FILES[@]}"; do
		base="$(basename "$f")"
		dir="$(dirname "$f")"
		assert_grep "$TMP_DIR/main.adb" "name:[[:space:]]*${dir}$" "apk contains dir $dir"
		assert_grep "$TMP_DIR/main.adb" "name:[[:space:]]*${base}$" "apk contains file $f"
	done

	assert_grep "$TMP_DIR/i18n.adb" 'name:[[:space:]]*luci-i18n-homepage-zh-cn$' 'i18n apk name'
	assert_grep "$TMP_DIR/i18n.adb" 'arch:[[:space:]]*noarch$' 'i18n apk arch=noarch'
	assert_grep "$TMP_DIR/i18n.adb" 'luci-app-homepage' 'i18n apk depends on main'
	assert_grep "$TMP_DIR/i18n.adb" 'homepage\.zh-cn\.lmo$' 'i18n apk contains homepage.zh-cn.lmo'
	assert_grep "$TMP_DIR/i18n.adb" 'luci-i18n-homepage-zh-cn$' 'i18n apk contains uci-defaults'

else
	echo "ERROR: unsupported format '$FORMAT' (expected ipk or apk)" >&2
	exit 1
fi

echo "All ${FORMAT} package verification checks passed!"
