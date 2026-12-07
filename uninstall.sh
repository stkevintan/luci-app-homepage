#!/bin/sh
set -e

echo "Uninstalling luci-app-homepage..."

if [ -x /etc/init.d/homepage ]; then
	/etc/init.d/homepage stop >/dev/null 2>&1 || true
	/etc/init.d/homepage disable >/dev/null 2>&1 || true
fi

if [ -x /usr/libexec/homepage-sync.uc ]; then
	/usr/libexec/homepage-sync.uc cleanup >/dev/null 2>&1 || true
fi

if [ -f /etc/crontabs/root ] && grep -Fq '# homepage-bing' /etc/crontabs/root; then
	grep -Fv '# homepage-bing' /etc/crontabs/root > /etc/crontabs/root.tmp || true
	mv -f /etc/crontabs/root.tmp /etc/crontabs/root
	/etc/init.d/cron restart >/dev/null 2>&1 || true
fi

rm -rf \
	/usr/share/homepage \
	/usr/libexec/homepage-sync.uc \
	/usr/libexec/homepage-bing.sh \
	/etc/init.d/homepage \
	/usr/share/rpcd/ucode/homepage.uc \
	/usr/share/rpcd/acl.d/luci-app-homepage.json \
	/usr/share/luci/menu.d/luci-app-homepage.json \
	/www/luci-static/resources/view/homepage \
	/www/luci-static/resources/homepage \
	/tmp/homepage \
	/var/run/homepage.state

if [ "${PURGE_CONFIG:-0}" = "1" ]; then
	rm -rf /etc/homepage /etc/config/homepage
fi

rm -rf /tmp/luci-indexcache /tmp/luci-modulecache/*
/etc/init.d/rpcd restart >/dev/null 2>&1 || true

echo "luci-app-homepage uninstalled."
