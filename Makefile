# SPDX-License-Identifier: Apache-2.0

include $(TOPDIR)/rules.mk

LUCI_TITLE:=LuCI Homepage - Lightweight static navigation dashboard
LUCI_DESCRIPTION:=Ultra-lightweight pure-static Homepage-style bookmark and service dashboard for OpenWrt with subpath/port hosting, YAML editor (external Monaco with textarea fallback), and local/URL/Bing daily wallpaper support.
LUCI_DEPENDS:=+luci-base +uhttpd +rpcd-mod-ucode +cgi-io
LUCI_PKGARCH:=all

PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=stkevintan <stkevintan@zju.edu.cn>

define Package/luci-app-homepage/conffiles
/etc/config/homepage
/etc/homepage/
endef

define Package/luci-app-homepage/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /tmp/luci-indexcache.*
	rm -rf /tmp/luci-modulecache/
	/etc/init.d/rpcd reload 2>/dev/null
	/etc/init.d/homepage enable 2>/dev/null
	/etc/init.d/homepage restart 2>/dev/null
	exit 0
}
endef

define Package/luci-app-homepage/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	/etc/init.d/homepage stop 2>/dev/null
	/etc/init.d/homepage disable 2>/dev/null
	/usr/libexec/homepage-sync.uc cleanup 2>/dev/null
	if [ -f /etc/crontabs/root ] && grep -Fq '# homepage-bing' /etc/crontabs/root; then
		grep -Fv '# homepage-bing' /etc/crontabs/root > /etc/crontabs/root.tmp || true
		mv -f /etc/crontabs/root.tmp /etc/crontabs/root
		/etc/init.d/cron restart 2>/dev/null || true
	fi
	exit 0
}
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
