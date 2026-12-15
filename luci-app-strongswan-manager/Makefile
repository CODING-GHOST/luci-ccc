include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-strongswan-manager
PKG_VERSION:=0.2.0
PKG_RELEASE:=2
PKG_LICENSE:=GPL-2.0-only
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-strongswan-manager
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Native strongSwan service, session, address pool and account manager
  DEPENDS:=+luci-base +rpcd +strongswan-ipsec +strongswan-mod-stroke +python3
endef


define Build/Compile
endef

define Package/luci-app-strongswan-manager/install
	$(INSTALL_DIR) $(1)/www
	$(CP) ./root/* $(1)/
	$(CP) ./htdocs/* $(1)/www/
endef

$(eval $(call BuildPackage,luci-app-strongswan-manager))
