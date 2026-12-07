#!/bin/sh
set -e

BING_DIR="/tmp/homepage/bing"
mkdir -p "$BING_DIR"
chmod 755 /tmp/homepage "$BING_DIR"

MKT="${1:-$(uci -q get homepage.main.bing_mkt || echo zh-CN)}"
RES="${2:-$(uci -q get homepage.main.bing_resolution || echo 1920x1080)}"
[ -n "$MKT" ] || MKT="zh-CN"
[ -n "$RES" ] || RES="1920x1080"

API_URL="https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=${MKT}"
JSON_TMP="${BING_DIR}/api.json.tmp"
IMG_TMP="${BING_DIR}/bing.jpg.tmp"

fetch_url() {
	local url="$1"
	local out="$2"
	if command -v curl >/dev/null 2>&1; then
		curl -fsSL --connect-timeout 10 --max-time 30 -A "Mozilla/5.0" "$url" -o "$out"
	elif command -v uclient-fetch >/dev/null 2>&1; then
		uclient-fetch -q -T 20 -O "$out" "$url"
	else
		wget -q -T 20 -O "$out" "$url"
	fi
}

cleanup() {
	rm -f "$JSON_TMP" "$IMG_TMP"
}
trap cleanup EXIT

fetch_url "$API_URL" "$JSON_TMP"

URLBASE=$(jsonfilter -i "$JSON_TMP" -e '@.images[0].urlbase' 2>/dev/null || true)
URLRAW=$(jsonfilter -i "$JSON_TMP" -e '@.images[0].url' 2>/dev/null || true)
COPYRIGHT=$(jsonfilter -i "$JSON_TMP" -e '@.images[0].copyright' 2>/dev/null || true)
COPYRIGHTLINK=$(jsonfilter -i "$JSON_TMP" -e '@.images[0].copyrightlink' 2>/dev/null || true)
STARTDATE=$(jsonfilter -i "$JSON_TMP" -e '@.images[0].startdate' 2>/dev/null || true)

if [ -n "$URLBASE" ]; then
	IMG_URL="https://www.bing.com${URLBASE}_${RES}.jpg"
elif [ -n "$URLRAW" ]; then
	IMG_URL="https://www.bing.com${URLRAW}"
else
	echo "Failed to parse Bing wallpaper response" >&2
	exit 1
fi

if ! fetch_url "$IMG_URL" "$IMG_TMP"; then
	if [ -n "$URLRAW" ]; then
		IMG_URL="https://www.bing.com${URLRAW}"
		fetch_url "$IMG_URL" "$IMG_TMP"
	else
		echo "Failed to download Bing image" >&2
		exit 1
	fi
fi

chmod 644 "$IMG_TMP"
mv -f "$IMG_TMP" "${BING_DIR}/bing.jpg"

IMG_URL="$IMG_URL" COPYRIGHT="$COPYRIGHT" COPYRIGHTLINK="$COPYRIGHTLINK" STARTDATE="$STARTDATE" MKT="$MKT" RES="$RES" \
ucode -e '
import { writefile, chmod } from "fs";
let meta = {
	url: getenv("IMG_URL") || "",
	copyright: getenv("COPYRIGHT") || "",
	copyrightlink: getenv("COPYRIGHTLINK") || "",
	startdate: getenv("STARTDATE") || "",
	mkt: getenv("MKT") || "zh-CN",
	resolution: getenv("RES") || "1920x1080",
	updated_at: time()
};
writefile("/tmp/homepage/bing/meta.json", sprintf("%J\n", meta));
chmod("/tmp/homepage/bing/meta.json", 0o644);
'

if [ -x /usr/libexec/homepage-sync.uc ]; then
	/usr/libexec/homepage-sync.uc settings >/dev/null 2>&1 || true
fi
