# luci-app-homepage

An ultra-lightweight, pure-static [Homepage](https://gethomepage.dev/)-style navigation dashboard plugin for **OpenWrt / ImmortalWrt (LuCI 24.10 / 25.12+)**.

Designed for routers with limited flash and RAM: zero Node.js, zero Docker, zero background runtime in subpath mode, and ~12 KB gzipped static frontend.

![Preview](docs/screenshot.png)

## Features

- **Pure Static Frontend (~12 KB gzipped)**: Vanilla HTML / CSS / JS with a zero-dependency client-side YAML parser. Glassmorphic cards, responsive layout, dark/light theme toggle, automatic English / Chinese browser locale support, and live filter + web search (`/` to focus, `Esc` to clear).
- **Offline-First & Zero Outbound by Default**: Works completely offline out of the box (solid-color backdrop, local colored monogram badges, built-in `<textarea>` YAML editor). All external integrations (Bing wallpaper, CDN icon shorthands, Monaco Editor CDN) are strictly opt-in.
- **Dual Hosting Modes**:
  - **Subpath mode** (default): Mounted under `/<subpath>/` (e.g. `http://192.168.1.1/home/`) on the existing LuCI `uhttpd` — **zero extra resident processes**.
  - **Dedicated Port mode**: Managed by `procd` running an isolated lightweight `uhttpd` on any port (`1024–65535`).
- **Homepage-Compatible YAML Schema**: Supports `layout` (`style: row`, `columns`), `services`, and `bookmarks`, plus local uploaded icons (`/icons/custom.svg`), Emoji, direct URLs, colored monogram fallback, and optional CDN shorthands (`openwrt`, `proxmox`, `sh-fnos`).
- **LuCI YAML Editor**: Built-in `<textarea>` editor with live YAML syntax validation and `Ctrl+S` saving, plus optional external **Monaco Editor CDN** support (disabled by default to keep LuCI admin free of third-party scripts).
- **Flexible Wallpapers & Custom Icons**:
  - **Solid Color** backdrop (default, zero network requests).
  - **Local Upload**: Upload custom wallpapers and icons directly in LuCI (`/etc/homepage/assets/`).
  - **External Image URL** or **Optional Bing Daily Wallpaper** cached in `/tmp` RAM (zero flash wear) with optional daily cron refresh and one-click manual refresh.
- **Native OpenWrt Architecture**: `ucode` rpcd backend, standard `luci.mk` packaging (`PKGARCH:=all`), `conffiles` preservation across `sysupgrade`, and `po` i18n (`en` + `zh_Hans`).

## Installation

### Option 1: Prebuilt Packages (GitHub Releases — Recommended)

Download the architecture-independent (`all` / `noarch`) packages from [GitHub Releases](https://github.com/stkevintan/luci-app-homepage/releases) and verify with `SHA256SUMS.txt`:

**OpenWrt 25.12+ (`apk`):**

```sh
apk add --allow-untrusted luci-app-homepage-<version>.apk
# Optional Simplified Chinese translation:
apk add --allow-untrusted luci-i18n-homepage-zh-cn-<version>.apk
```

**OpenWrt 24.10 (`opkg`):**

```sh
opkg install luci-app-homepage_<version>_all.ipk
# Optional Simplified Chinese translation:
opkg install luci-i18n-homepage-zh-cn_<version>_all.ipk
```

### Option 2: Build with OpenWrt SDK / Buildroot

```sh
git clone https://github.com/stkevintan/luci-app-homepage.git package/luci-app-homepage
make package/luci-app-homepage/compile V=s
```

Then install the generated `.apk` (OpenWrt 25.12+) or `.ipk` (OpenWrt 24.10) along with optional `luci-i18n-homepage-zh-cn`.

### Option 3: Direct Install on OpenWrt (No SDK Required)

Ensure `uhttpd`, `luci-base`, `rpcd-mod-ucode`, and `cgi-io` are installed (standard on OpenWrt 24.10 / 25.12 LuCI builds), then run on your router:

```sh
wget -O /tmp/luci-app-homepage.tar.gz https://github.com/stkevintan/luci-app-homepage/archive/refs/heads/main.tar.gz
tar -xzf /tmp/luci-app-homepage.tar.gz -C /tmp
sh /tmp/luci-app-homepage-main/install.sh
rm -rf /tmp/luci-app-homepage.tar.gz /tmp/luci-app-homepage-main
```

To uninstall:

```sh
sh /path/to/uninstall.sh
```

## Configuration

After installation, open **LuCI → Services → Homepage**:

- **Settings**: Choose `Subpath` or `Dedicated Port`, customize title/theme/search bar, pick background source (Bing / Upload / URL / Solid Color), and tune blur/brightness/visibility.
- **YAML Config**: Edit `/etc/homepage/config.yaml` directly in Monaco Editor (or fallback textarea).
- **Wallpapers & Icons**: Upload/delete local wallpapers and custom SVG/PNG/ICO icons, or refresh the cached Bing daily wallpaper.

### Example `config.yaml`

```yaml
layout:
  General:
    style: row
    columns: 4

services:
  - General:
      - OpenWrt:
          icon: openwrt
          href: http://192.168.1.1/
          description: Router Administration
      - NAS:
          icon: synology
          href: http://192.168.1.3:5000/
          description: Network Storage

bookmarks:
  - Developer:
      - GitHub:
          - icon: github
            href: https://github.com/
```

## Privacy & Optional External Requests

By default after installation, `luci-app-homepage` makes **zero outbound network requests** from either the router or the browser:

| Feature | Default | External Domain (only when enabled) |
| --- | --- | --- |
| Background Source | `Solid Color` (offline) | `www.bing.com` (when switched to Bing Daily Wallpaper) or user-configured URL |
| Icon Shorthands (`icon_cdn`) | Disabled (local monograms) | `cdn.jsdelivr.net` (`dashboard-icons` / `selfh.st`) |
| Monaco YAML Editor (`monaco_cdn`) | Empty (built-in `<textarea>`) | User-specified CDN base URL (e.g. `cdn.jsdelivr.net`) |

## Development & Tests

```sh
node tests/yaml.test.js
node tests/i18n-defaults.test.js
```

## License

[Apache-2.0](LICENSE)
