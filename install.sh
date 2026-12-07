#!/bin/sh
set -e

BASE_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$BASE_DIR/root"
HTDOCS_DIR="$BASE_DIR/htdocs"

echo "Installing luci-app-homepage..."

mkdir -p \
	/etc/homepage/assets/bg \
	/etc/homepage/assets/icons \
	/usr/share/homepage/www \
	/usr/share/rpcd/ucode \
	/usr/share/rpcd/acl.d \
	/usr/share/luci/menu.d \
	/www/luci-static/resources/view/homepage \
	/www/luci-static/resources/homepage \
	/usr/libexec

# Static frontend
cp -f "$ROOT_DIR/usr/share/homepage/www/"* /usr/share/homepage/www/
chmod 644 /usr/share/homepage/www/*

# Backend scripts & rpcd
cp -f "$ROOT_DIR/usr/libexec/homepage-sync.uc" /usr/libexec/homepage-sync.uc
cp -f "$ROOT_DIR/usr/libexec/homepage-bing.sh" /usr/libexec/homepage-bing.sh
chmod 755 /usr/libexec/homepage-sync.uc /usr/libexec/homepage-bing.sh

cp -f "$ROOT_DIR/etc/init.d/homepage" /etc/init.d/homepage
chmod 755 /etc/init.d/homepage

cp -f "$ROOT_DIR/usr/share/rpcd/ucode/homepage.uc" /usr/share/rpcd/ucode/homepage.uc
cp -f "$ROOT_DIR/usr/share/rpcd/acl.d/luci-app-homepage.json" /usr/share/rpcd/acl.d/luci-app-homepage.json
cp -f "$ROOT_DIR/usr/share/luci/menu.d/luci-app-homepage.json" /usr/share/luci/menu.d/luci-app-homepage.json
chmod 644 /usr/share/rpcd/ucode/homepage.uc /usr/share/rpcd/acl.d/luci-app-homepage.json /usr/share/luci/menu.d/luci-app-homepage.json

# LuCI views
cp -f "$HTDOCS_DIR/luci-static/resources/view/homepage/"*.js /www/luci-static/resources/view/homepage/
chmod 644 /www/luci-static/resources/view/homepage/*.js

# Default configs (preserve existing user config unless FORCE_CONFIG=1)
if [ ! -f /etc/config/homepage ] || [ "${FORCE_CONFIG:-0}" = "1" ]; then
	cp -f "$ROOT_DIR/etc/config/homepage" /etc/config/homepage
	chmod 644 /etc/config/homepage
fi

# Run uci-defaults migration (e.g. preserve icon_cdn on upgrades from older releases)
sh "$ROOT_DIR/etc/uci-defaults/50-luci-app-homepage"

if [ ! -f /etc/homepage/config.yaml ] || [ "${FORCE_CONFIG:-0}" = "1" ]; then
	cp -f "$ROOT_DIR/etc/homepage/config.yaml" /etc/homepage/config.yaml
	chmod 644 /etc/homepage/config.yaml
fi

# Register sysupgrade preservation
if [ -f /etc/sysupgrade.conf ]; then
	grep -Fxq '/etc/homepage/' /etc/sysupgrade.conf || echo '/etc/homepage/' >> /etc/sysupgrade.conf
fi

# Clear LuCI index cache & reload services
rm -rf /tmp/luci-indexcache /tmp/luci-indexcache.* /tmp/luci-modulecache/*
/etc/init.d/rpcd restart
/etc/init.d/homepage enable
/etc/init.d/homepage restart

echo "luci-app-homepage installed successfully."
