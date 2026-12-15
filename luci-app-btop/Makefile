include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-btop
PKG_VERSION:=0.1.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-only
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-btop
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Live system and process monitor for LuCI
  DEPENDS:=+luci-base +rpcd +python3
endef

define Build/Compile
endef

define Package/luci-app-btop/install
	$(INSTALL_DIR) $(1)/www $(1)/usr/libexec/rpcd
	$(CP) ./root/usr/share $(1)/usr/
	$(INSTALL_BIN) ./root/usr/libexec/rpcd/ccc.btop $(1)/usr/libexec/rpcd/
	$(CP) ./htdocs/* $(1)/www/
endef

$(eval $(call BuildPackage,luci-app-btop))
