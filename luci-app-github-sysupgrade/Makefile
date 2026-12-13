include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-github-sysupgrade
PKG_VERSION:=0.1.0
PKG_RELEASE:=2
PKG_LICENSE:=GPL-2.0-only
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-github-sysupgrade
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=GitHub Release firmware updates
  DEPENDS:=+luci-base +luci-mod-system +rpcd +curl +ca-bundle +python3
endef

define Package/luci-app-github-sysupgrade/conffiles
/etc/config/github_sysupgrade
endef

define Build/Compile
endef

define Package/luci-app-github-sysupgrade/install
	$(INSTALL_DIR) $(1)/www
	$(CP) ./root/* $(1)/
	$(CP) ./htdocs/* $(1)/www/
endef

$(eval $(call BuildPackage,luci-app-github-sysupgrade))
