# TabRay

<div dir="rtl">

**TabRay** یک اکستنشن کروم است که کانفیگ‌های V2Ray / Xray (یعنی VLESS، VMess، Trojan و Shadowsocks) را می‌گیرد و **فقط کروم** را از آن‌ها رد می‌کند. بقیه‌ی برنامه‌های سیستم دست‌نخورده می‌مانند.

<img src="docs/screenshot-main.png" width="300" alt="TabRay"> <img src="docs/screenshot-settings.png" width="300" alt="تنظیمات">

## امکانات

- افزودن کانفیگ با لینک (`vless://`، `vmess://`، `trojan://`، `ss://`)، چند لینک با هم، متن base64، کانفیگ JSON کامل Xray و **لینک اشتراک** (Subscription)
- پشتیبانی از TCP، WebSocket، gRPC، HTTPUpgrade، XHTTP، mKCP و امنیت TLS و **Reality** (با flow و fingerprint)
- **خاموش کردن VPN برای هر سایت** از روی همان تب، با یک کلید؛ یا برعکس: «فقط این سایت‌ها از VPN رد شوند»
- **پینگ TCP** و **تست واقعی** (درخواست HTTPS از داخل خود تونل) برای یک یا همه‌ی کانفیگ‌ها، و مرتب‌سازی بر اساس پینگ
- **جلوگیری از نشت IP**: محافظت WebRTC، DNS از داخل تونل، و Kill Switch
- نمایش IP خروجی و کشور، زمان اتصال، لاگ Xray
- اتصال دوباره‌ی خودکار، Fragment، Mux
- رابط فارسی و انگلیسی، تم تیره و روشن

## چطور کار می‌کند

اکستنشن کروم اجازه‌ی باز کردن سوکت خام ندارد، پس خودش نمی‌تواند پروتکل‌های V2Ray را اجرا کند. برای همین TabRay دو بخش دارد:

1. **اکستنشن** (پوشه‌ی `extension`): رابط کاربری، خواندن کانفیگ‌ها، تنظیم پروکسی کروم.
2. **برنامه‌ی کمکی** (`tabray-host`): یک فایل اجرایی کوچک که کروم خودش آن را اجرا می‌کند (Native Messaging). این برنامه Xray-core را روی یک پورت SOCKS5 محلی (`127.0.0.1`) بالا می‌آورد و پینگ می‌گیرد. با بسته شدن کروم، Xray هم بسته می‌شود.

چون پروکسی فقط داخل کروم تنظیم می‌شود، هیچ برنامه‌ی دیگری از VPN رد نمی‌شود.

## نصب

1. از صفحه‌ی [Releases](../../releases) فایل مربوط به سیستم خودتان را بگیرید و از حالت فشرده خارج کنید:
   - ویندوز: `TabRay-windows-amd64.zip`
   - مک: `TabRay-darwin-arm64.zip` (اپل سیلیکون) یا `TabRay-darwin-amd64.zip` (اینتل)
   - لینوکس: `TabRay-linux-amd64.zip`
2. **برنامه‌ی کمکی را نصب کنید:**
   - ویندوز: روی `install.bat` دوبار کلیک کنید.
   - مک و لینوکس: در ترمینال `./install.sh` را اجرا کنید.

   نصب‌کننده Xray-core را از [صفحه‌ی رسمی آن در GitHub](https://github.com/XTLS/Xray-core/releases) دانلود می‌کند. اگر دانلود نشد، فایل zip هسته (مثلاً `Xray-windows-64.zip`) را خودتان بگیرید، کنار نصب‌کننده بگذارید و دوباره اجرا کنید.
3. **اکستنشن را به کروم اضافه کنید:** به `chrome://extensions` بروید، «Developer mode» را روشن کنید، «Load unpacked» را بزنید و پوشه‌ی `extension` را انتخاب کنید.
4. روی آیکون TabRay بزنید، با دکمه‌ی + کانفیگ اضافه کنید و دکمه‌ی اتصال را بزنید.

نصب به دسترسی ادمین نیاز ندارد؛ همه‌چیز در پوشه‌ی کاربر نصب می‌شود (ویندوز: `%AppData%\TabRay`). برای حذف، `uninstall.bat` یا `./uninstall.sh` را اجرا کنید.

## خاموش کردن VPN برای یک سایت

سایت را باز کنید، روی آیکون TabRay بزنید و کلید کنار نام سایت را خاموش کنید. تب خودش دوباره بارگذاری می‌شود و روی آیکون نشان `OFF` می‌آید.

**یک نکته‌ی مهم:** کروم اجازه نمی‌دهد پروکسی برای هر تب جدا تنظیم شود؛ قاعده‌ها بر اساس **دامنه** هستند. یعنی اگر `example.com` را خاموش کنید، در همه‌ی تب‌ها مستقیم باز می‌شود، و اگر همان صفحه از دامنه‌ی دیگری (مثلاً یک CDN) چیزی بگیرد، آن درخواست همچنان از VPN رد می‌شود.

## جلوگیری از نشت IP

| مسیر نشت | کاری که TabRay می‌کند |
|---|---|
| WebRTC | سیاست `disable_non_proxied_udp`؛ WebRTC اجازه‌ی UDP مستقیم ندارد |
| DNS | نام سایت‌ها حل‌نشده به SOCKS5 داده می‌شود و سرور آن‌ها را حل می‌کند؛ پیش‌بارگذاری DNS کروم هم خاموش می‌شود |
| قطع شدن تونل | قاعده‌ی پروکسی هیچ مسیر مستقیمِ جایگزینی ندارد؛ اگر Xray بیفتد، سایت‌ها باز نمی‌شوند تا اتصال برگردد (Kill Switch) |
| شروع کروم | تا وقتی تونل بالا نیامده، قاعده‌ی قبلی سر جایش است و ترافیک مسدود می‌ماند |

چیزهایی که بهتر است بدانید:

- سایت‌هایی که خودتان VPN را برایشان خاموش کرده‌اید، IP واقعی شما را می‌بینند (هدف همین است).
- پورت SOCKS محلی رمز ندارد؛ هر برنامه‌ای روی همین کامپیوتر می‌تواند به آن وصل شود (مثل بقیه‌ی کلاینت‌های V2Ray).
- آدرس خودِ سرور کانفیگ با DNS سیستم شما حل می‌شود.
- اگر اکستنشن دیگری پروکسی کروم را کنترل کند، TabRay خطا می‌دهد و وصل نمی‌شود.

## ساخت از سورس

به Go 1.22 یا بالاتر نیاز دارید.

</div>

```sh
./scripts/build.sh        # dist/TabRay-<os>-<arch>.zip for every platform
npm test                  # parser, config builder and PAC tests
```

<div dir="rtl">

تست کامل داخل کروم واقعی (با یک Xray آزمایشی که در `tests/mockxray` است):

</div>

```sh
mkdir -p /tmp/tb
(cd host && go build -o /tmp/tb/tabray-host .)
(cd tests/mockxray && go build -o /tmp/tb/xray .)
python3 tests/host_test.py /tmp/tb/tabray-host
npm i puppeteer-core && node tests/e2e.mjs /tmp/tb
```

---

## English

TabRay is a Chrome extension that runs V2Ray / Xray configs (VLESS, VMess, Trojan, Shadowsocks) for **Chrome only**. Other apps on the computer are not affected.

**Features:** share links, base64 bodies, full Xray JSON and subscription URLs · TCP / WS / gRPC / HTTPUpgrade / XHTTP / mKCP with TLS or Reality · per-site VPN switch from the current tab, or an "only these sites" mode · TCP ping and a real delay test through the tunnel · WebRTC protection, remote DNS and a kill switch · exit IP, uptime, Xray log · auto-reconnect, fragment, mux · Persian and English UI.

**How it works.** A Chrome extension cannot open raw sockets, so it cannot speak these protocols itself. TabRay is two parts: the extension (`extension/`), and a small native-messaging helper (`host/`, Go, no dependencies) that Chrome starts on demand. The helper runs Xray-core on a loopback SOCKS5 port and the extension points Chrome's proxy (a PAC script) at it. When Chrome exits, Xray stops.

**Install.**

1. Download the zip for your system from [Releases](../../releases) and unpack it.
2. Run `install.bat` (Windows) or `./install.sh` (macOS, Linux). It installs the helper for the current user, registers it with Chrome, and downloads Xray-core from its official GitHub releases. If the download fails, put the Xray zip next to the installer and run it again.
3. Open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and select the `extension` folder.

**Per-site, not per-tab.** Chrome has no per-tab proxy setting; rules are matched by host name. Turning the VPN off for `example.com` applies in every tab, and requests that page makes to other domains still use the VPN.

**Leak protection.** WebRTC is limited to the proxy (`disable_non_proxied_udp`). Host names are handed to SOCKS5 unresolved, so DNS happens at the server. The PAC script has no direct fallback, so when the tunnel is down requests fail instead of leaving with your real IP. Sites you bypass see your real IP by design, the local SOCKS port has no password, and the config's own server address is resolved by your system DNS.

**Layout.**

```
extension/   MV3 extension (background service worker, popup, parser, PAC)
host/        native messaging host (runs Xray, ping tests, installer)
packaging/   install / uninstall scripts shipped in the release zips
tests/       unit tests, host protocol test, end-to-end Chrome test
scripts/     build.sh
```

License: MIT. Vazirmatn font: OFL 1.1. Xray-core is a separate MPL-2.0 project.
