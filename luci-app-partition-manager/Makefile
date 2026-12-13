include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-partition-manager
PKG_VERSION:=0.1.0
PKG_RELEASE:=3
PKG_LICENSE:=GPL-2.0-only
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-partition-manager
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=GPT ext4 data partition maintenance
  DEPENDS:=@TARGET_x86_64 +luci-base +rpcd +rpcd-mod-file +python3 +python3-ctypes +e2fsprogs +resize2fs +kmod-fs-ext4
endef

define Build/Compile
endef

define Package/luci-app-partition-manager/install
	$(INSTALL_DIR) $(1)/www
	$(CP) ./root/* $(1)/
	$(CP) ./htdocs/* $(1)/www/
endef

$(eval $(call BuildPackage,luci-app-partition-manager))
