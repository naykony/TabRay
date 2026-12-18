<div align="center">

<img src="extension/icons/on-128.png" width="96" alt="TabRay">

# TabRay

**V2Ray / Xray فقط برای کروم — با کلید خاموش/روشن برای هر سایت**

V2Ray / Xray for Chrome only, with a per-site switch

[![CI](https://github.com/naykony/TabRay/actions/workflows/ci.yml/badge.svg)](https://github.com/naykony/TabRay/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2bd391.svg)](LICENSE)
![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-5b8cff.svg)
![Platforms](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-supported-8c95a5.svg)

[فارسی](#فارسی) · [English](#english)

<img src="docs/screenshot-main.png" width="270" alt="صفحه‌ی اصلی"> <img src="docs/screenshot-settings.png" width="270" alt="تنظیمات"> <img src="docs/screenshot-english.png" width="270" alt="English UI">

<sub>تصاویر با داده‌ی نمونه گرفته شده‌اند · Screenshots use sample data</sub>

</div>

---

<div dir="rtl">

## فارسی

TabRay کانفیگ‌های VLESS، VMess، Trojan و Shadowsocks را می‌گیرد و **فقط کروم** را از آن‌ها رد می‌کند. تلگرام، بازی، دانلود منیجر و بقیه‌ی برنامه‌های سیستم دست‌نخورده می‌مانند. برای هر سایتی که نمی‌خواهید از VPN رد شود (بانک، سایت‌های داخلی) یک کلید روی همان تب دارید.

### ✨ امکانات

| | |
|---|---|
| 🔗 **همه‌جور کانفیگ** | لینک `vless://` `vmess://` `trojan://` `ss://`، چند لینک با هم، متن base64، JSON کامل Xray و لینک اشتراک |
| 🧩 **ترنسپورت‌ها** | TCP، WebSocket، gRPC، HTTPUpgrade، XHTTP، mKCP با TLS یا Reality |
| 🎯 **کلید هر سایت** | VPN را برای سایتِ تب فعلی خاموش یا روشن کنید؛ یا حالت «فقط این سایت‌ها» |
| ⚡ **پینگ و تست واقعی** | پینگ TCP و تست تأخیر واقعی از داخل تونل، برای یک یا همه‌ی کانفیگ‌ها، با مرتب‌سازی |
| 🛡️ **ضد نشت IP** | محافظت WebRTC، DNS از داخل تونل، Kill Switch |
| 🔄 **پایدار** | اتصال دوباره‌ی خودکار، Fragment، Mux |
| 🌍 **رابط** | فارسی و انگلیسی، تم تیره و روشن، نمایش IP خروجی و زمان اتصال |

### 🚀 نصب در دو قدم

**۱. اکستنشن را به کروم اضافه کنید.** [`TabRay-extension.zip`](https://github.com/naykony/TabRay/raw/main/download/TabRay-extension.zip) را دانلود و از حالت فشرده خارج کنید. به `chrome://extensions` بروید، **Developer mode** را روشن کنید، **Load unpacked** را بزنید و پوشه‌ی بازشده را انتخاب کنید.

**۲. روی آیکون TabRay بزنید.** بار اول خودش راهنمای نصب برنامه‌ی کمکی را نشان می‌دهد و بعد از نصب، بدون بستن کروم آن را تشخیص می‌دهد:

- **ویندوز:** دکمه‌ی «دانلود نصب‌کننده» را بزنید و فایل [`TabRay-Setup-windows-x64.exe`](https://github.com/naykony/TabRay/raw/main/download/TabRay-Setup-windows-x64.exe) را اجرا کنید. فایل امضای دیجیتال ندارد، پس ویندوز احتمالاً هشدار می‌دهد: **More info** و بعد **Run anyway**.
- **مک و لینوکس:** این یک خط را در ترمینال اجرا کنید:

</div>

```sh
curl -fsSL https://github.com/naykony/TabRay/raw/main/download/get.sh | sh
```

<div dir="rtl">

نصب به دسترسی ادمین نیاز ندارد. نصب‌کننده Xray-core را از [صفحه‌ی رسمی‌اش](https://github.com/XTLS/Xray-core/releases) دانلود می‌کند.

حالا با **+** کانفیگ خودتان را اضافه کنید و دکمه‌ی اتصال را بزنید.

<div align="center"><img src="docs/screenshot-setup.png" width="270" alt="راهنمای نصب داخل اکستنشن"> <img src="docs/screenshot-add.png" width="270" alt="افزودن کانفیگ"></div>

<details>
<summary>نصب دستی (اگر دانلود خودکار کار نکرد)</summary>

بسته‌ی کامل سیستم خودتان را بگیرید: [ویندوز](https://github.com/naykony/TabRay/raw/main/download/TabRay-windows-amd64.zip) · [مک اپل سیلیکون](https://github.com/naykony/TabRay/raw/main/download/TabRay-darwin-arm64.zip) · [مک اینتل](https://github.com/naykony/TabRay/raw/main/download/TabRay-darwin-amd64.zip) · [لینوکس x64](https://github.com/naykony/TabRay/raw/main/download/TabRay-linux-amd64.zip) · [لینوکس ARM](https://github.com/naykony/TabRay/raw/main/download/TabRay-linux-arm64.zip)

داخل هر بسته پوشه‌ی `extension`، برنامه‌ی کمکی و `install.bat` یا `install.sh` هست. اگر Xray-core دانلود نشد، فایل zip هسته (مثلاً `Xray-windows-64.zip`) را کنار نصب‌کننده بگذارید و دوباره اجرا کنید.

</details>

### 🧠 چطور کار می‌کند

اکستنشن کروم اجازه‌ی باز کردن سوکت خام ندارد و خودش نمی‌تواند پروتکل‌های V2Ray را اجرا کند. برای همین TabRay دو بخش دارد:

</div>

```mermaid
flowchart LR
    A[اکستنشن TabRay] -- Native Messaging --> B[tabray-host]
    B -- اجرا و کنترل --> C[Xray-core]
    D[تب‌های کروم] -- "PAC → SOCKS5 127.0.0.1" --> C
    C -- تونل --> E[(سرور شما)]
    D -. سایت‌های خاموش‌شده .-> F[(اینترنت مستقیم)]
```

<div dir="rtl">

- **اکستنشن** کانفیگ‌ها را می‌خواند و پروکسی کروم را تنظیم می‌کند.
- **برنامه‌ی کمکی** (`tabray-host`) را خود کروم اجرا می‌کند. این برنامه Xray-core را روی یک پورت محلی بالا می‌آورد و پینگ می‌گیرد. با بسته شدن کروم، Xray هم بسته می‌شود.

### 🎯 خاموش کردن VPN برای یک سایت

سایت را باز کنید، روی آیکون TabRay بزنید و کلید کنار نام سایت را خاموش کنید. تب دوباره بارگذاری می‌شود و روی آیکون نشان `OFF` می‌آید.

> **نکته:** کروم پروکسی جدا برای هر تب ندارد؛ قاعده‌ها بر اساس **دامنه** هستند. اگر `example.com` را خاموش کنید، در همه‌ی تب‌ها مستقیم باز می‌شود، و درخواست‌هایی که همان صفحه به دامنه‌های دیگر (مثلاً CDN) می‌فرستد همچنان از VPN رد می‌شوند.

### 🛡️ جلوگیری از نشت IP

| مسیر نشت | کاری که TabRay می‌کند |
|---|---|
| WebRTC | سیاست `disable_non_proxied_udp`؛ WebRTC اجازه‌ی UDP مستقیم ندارد |
| DNS | نام سایت‌ها حل‌نشده به SOCKS5 داده می‌شود و سرور آن‌ها را حل می‌کند |
| قطع شدن تونل | قاعده‌ی پروکسی مسیر مستقیمِ جایگزین ندارد؛ اگر Xray بیفتد سایت‌ها باز نمی‌شوند تا اتصال برگردد |
| شروع کروم | تا وقتی تونل بالا نیامده، ترافیک مسدود می‌ماند |

محدودیت‌ها:

- سایت‌هایی که خودتان VPN را برایشان خاموش کرده‌اید، IP واقعی شما را می‌بینند.
- پورت SOCKS محلی رمز ندارد؛ برنامه‌های دیگرِ همین کامپیوتر هم می‌توانند به آن وصل شوند.
- آدرس خودِ سرور کانفیگ با DNS سیستم شما حل می‌شود.
- اگر اکستنشن دیگری پروکسی کروم را کنترل کند، TabRay وصل نمی‌شود و خطا می‌دهد.

### ❓ پرسش‌های رایج

**چرا فقط اکستنشن کافی نیست؟** چون کروم به اکستنشن‌ها اجازه‌ی اتصال TCP خام نمی‌دهد. برنامه‌ی کمکی همین یک کار را انجام می‌دهد.

**«برنامه‌ی کمکی نصب نیست» می‌بینم.** نصب‌کننده را اجرا کنید، بعد کروم را کامل ببندید و باز کنید. در تنظیمات اکستنشن «بررسی دوباره» را بزنید.

**وصل نمی‌شود.** در تنظیمات «لاگ Xray» را ببینید؛ خطای هسته همان‌جا می‌آید. «تست واقعی» هم نشان می‌دهد کانفیگ اصلاً کار می‌کند یا نه.

**حذف.** `uninstall.bat` یا `./uninstall.sh` را اجرا کنید و اکستنشن را از `chrome://extensions` بردارید.

### 🛠️ ساخت از سورس

به Go 1.22 یا بالاتر نیاز دارید.

</div>

```sh
./scripts/build.sh        # dist/TabRay-<os>-<arch>.zip for every platform
npm test                  # parser, config builder and PAC tests

# full test in a real Chrome, with the stand-in Xray from tests/mockxray
mkdir -p /tmp/tb
(cd host && go build -o /tmp/tb/tabray-host .)
(cd tests/mockxray && go build -o /tmp/tb/xray .)
python3 tests/host_test.py /tmp/tb/tabray-host
npm i && node tests/e2e.mjs /tmp/tb
```

---

## English

TabRay runs your VLESS, VMess, Trojan and Shadowsocks configs for **Chrome only**. Every other app on the computer keeps its normal connection, and each site gets its own VPN switch, right from the tab you are on.

### ✨ Features

| | |
|---|---|
| 🔗 **Any config** | `vless://` `vmess://` `trojan://` `ss://` links, several at once, base64 bodies, full Xray JSON, subscription URLs |
| 🧩 **Transports** | TCP, WebSocket, gRPC, HTTPUpgrade, XHTTP, mKCP with TLS or Reality |
| 🎯 **Per-site switch** | Turn the VPN off or on for the current site, or use "only these sites" mode |
| ⚡ **Ping and real delay** | TCP ping and a real delay test through the tunnel, for one config or all, with sorting |
| 🛡️ **Leak protection** | WebRTC protection, DNS through the tunnel, kill switch |
| 🔄 **Resilient** | Auto-reconnect, fragment, mux |
| 🌍 **UI** | Persian and English, dark and light, exit IP and uptime |

### 🚀 Install

1. **Add the extension.** Download [`TabRay-extension.zip`](https://github.com/naykony/TabRay/raw/main/download/TabRay-extension.zip) and unpack it. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the unpacked folder.
2. **Click the TabRay icon.** On first run it shows how to install the helper, and it notices the install without a Chrome restart.
   - **Windows:** press "Download installer" and run [`TabRay-Setup-windows-x64.exe`](https://github.com/naykony/TabRay/raw/main/download/TabRay-Setup-windows-x64.exe). The file is not code-signed, so Windows will probably warn: **More info**, then **Run anyway**.
   - **macOS and Linux:** run `curl -fsSL https://github.com/naykony/TabRay/raw/main/download/get.sh | sh` in a terminal.

No admin rights needed. The installer downloads Xray-core from its [official releases](https://github.com/XTLS/Xray-core/releases). Full packages for a manual install are in [`download/`](download).

### 🧠 How it works

A Chrome extension cannot open raw sockets, so it cannot speak these protocols itself. TabRay is two parts: the extension, and a small native-messaging helper (`host/`, Go, no dependencies) that Chrome starts on demand. The helper runs Xray-core on a loopback SOCKS5 port, and the extension points Chrome's proxy at it with a PAC script. When Chrome exits, Xray stops.

### 🎯 Per-site, not per-tab

Chrome has no per-tab proxy setting; rules match by host name. Turning the VPN off for `example.com` applies in every tab, and requests that page makes to other domains still use the VPN.

### 🛡️ Leak protection

| Leak path | What TabRay does |
|---|---|
| WebRTC | `disable_non_proxied_udp`: no direct UDP |
| DNS | Host names go to SOCKS5 unresolved; the server resolves them |
| Tunnel drop | The PAC script has no direct fallback, so requests fail until the tunnel is back |
| Browser start | Traffic stays blocked until the tunnel is up |

Limits: sites you bypass see your real IP; the local SOCKS port has no password; the config's own server address is resolved by your system DNS.

### 📁 Layout

```
extension/   MV3 extension (service worker, popup, parser, PAC)
host/        native messaging host (runs Xray, ping tests, installer)
packaging/   install / uninstall scripts shipped in the packages
download/    ready-made files (refreshed by scripts/publish.sh)
tests/       unit tests, host protocol test, end-to-end Chrome test
scripts/     build.sh
```

### 📜 License

MIT. The bundled Vazirmatn font is under OFL 1.1. Xray-core is a separate MPL-2.0 project that the installer downloads; it is not part of this repository.
