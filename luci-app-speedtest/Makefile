include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-speedtest
PKG_VERSION:=0.1.0
PKG_RELEASE:=3
PKG_LICENSE:=GPL-2.0-only
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-speedtest
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Network speed tests and volatile history for LuCI
  DEPENDS:=+luci-base +rpcd +python3 +ca-bundle
  # Runtime executables come from the target feed, not the plugin SDK.
  EXTRA_DEPENDS:=speedtest-go (>=1.7.10), librespeed-cli (>=1.0.14), iperf3 (>=3), ip-full (>=5)
endef

define Build/Compile
endef

define Package/luci-app-speedtest/install
	$(INSTALL_DIR) $(1)/www/cgi-bin $(1)/usr/libexec/rpcd
	$(CP) ./root/usr/share $(1)/usr/
	$(INSTALL_BIN) ./root/usr/libexec/rpcd/ccc.speedtest $(1)/usr/libexec/rpcd/
	$(INSTALL_BIN) ./root/www/cgi-bin/ccc-speedtest $(1)/www/cgi-bin/
	$(CP) ./htdocs/* $(1)/www/
endef

$(eval $(call BuildPackage,luci-app-speedtest))
