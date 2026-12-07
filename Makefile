# SPDX-License-Identifier: Apache-2.0

include $(TOPDIR)/rules.mk

LUCI_TITLE:=LuCI Homepage - Lightweight static navigation dashboard
LUCI_DESCRIPTION:=Ultra-lightweight pure-static Homepage-style bookmark and service dashboard for OpenWrt with subpath/port hosting, YAML editor (built-in textarea with optional external Monaco CDN), and offline solid-color, local upload, URL, or optional Bing daily wallpaper support.
LUCI_DEPENDS:=+luci-base +uhttpd +rpcd-mod-ucode +cgi-io
LUCI_PKGARCH:=all

PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=stkevintan <stkevintan@zju.edu.cn>
LUCI_MAINTAINER:=$(PKG_MAINTAINER)

define Package/luci-app-homepage/conffiles
/etc/config/homepage
/etc/homepage/
endef

define Package/luci-app-homepage/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || [ "$${PKG_UPGRADE}" = "1" ] || {
	if [ -f /etc/crontabs/root ] && grep -Fq '# homepage-bing' /etc/crontabs/root; then
		grep -Fv '# homepage-bing' /etc/crontabs/root > /etc/crontabs/root.tmp || true
		mv -f /etc/crontabs/root.tmp /etc/crontabs/root
		/etc/init.d/cron restart 2>/dev/null || true
	fi
	rm -rf /tmp/homepage /www/luci-static/resources/homepage
}
exit 0
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
