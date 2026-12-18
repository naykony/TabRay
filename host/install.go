package main

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type browser struct {
	name   string
	regKey string // Windows: HKCU\Software\<regKey>\NativeMessagingHosts
	macDir string // under ~/Library/Application Support
	nixDir string // under ~/.config
}

var browsers = []browser{
	{"Google Chrome", `Google\Chrome`, "Google/Chrome", "google-chrome"},
	{"Chromium", `Chromium`, "Chromium", "chromium"},
	{"Microsoft Edge", `Microsoft\Edge`, "Microsoft Edge", "microsoft-edge"},
	{"Brave", `BraveSoftware\Brave-Browser`, "BraveSoftware/Brave-Browser", "BraveSoftware/Brave-Browser"},
}

func xrayAssetName() (string, error) {
	key := runtime.GOOS + "/" + runtime.GOARCH
	m := map[string]string{
		"windows/amd64": "Xray-windows-64.zip",
		"windows/386":   "Xray-windows-32.zip",
		"windows/arm64": "Xray-windows-arm64-v8a.zip",
		"linux/amd64":   "Xray-linux-64.zip",
		"linux/386":     "Xray-linux-32.zip",
		"linux/arm64":   "Xray-linux-arm64-v8a.zip",
		"darwin/amd64":  "Xray-macos-64.zip",
		"darwin/arm64":  "Xray-macos-arm64-v8a.zip",
	}
	if n, ok := m[key]; ok {
		return n, nil
	}
	return "", fmt.Errorf("no Xray build known for %s", key)
}

func xrayURL() (string, error) {
	if u := os.Getenv("TABRAY_XRAY_URL"); u != "" {
		return u, nil
	}
	n, err := xrayAssetName()
	if err != nil {
		return "", err
	}
	return "https://github.com/XTLS/Xray-core/releases/latest/download/" + n, nil
}

func downloadXray(dir string, say func(string)) error {
	url, err := xrayURL()
	if err != nil {
		return err
	}
	say("Downloading Xray-core: " + url)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	client := &http.Client{Timeout: 10 * time.Minute}
	resp, err := client.Get(url)
	if err != nil {
		return fmt.Errorf("download failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("download failed: HTTP %d", resp.StatusCode)
	}
	tmp, err := os.CreateTemp(dir, "xray-*.zip")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := io.Copy(tmp, io.LimitReader(resp.Body, 200<<20)); err != nil {
		tmp.Close()
		return fmt.Errorf("download failed: %w", err)
	}
	tmp.Close()
	return unzipXray(tmp.Name(), dir)
}

// unzipXray extracts only the files we need, by base name (no path traversal).
func unzipXray(zipPath, dir string) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return fmt.Errorf("bad zip: %w", err)
	}
	defer zr.Close()
	want := map[string]bool{exeName("xray"): true, "geoip.dat": true, "geosite.dat": true, "wintun.dll": true}
	found := false
	for _, f := range zr.File {
		name := filepath.Base(strings.ReplaceAll(f.Name, `\`, "/"))
		if f.FileInfo().IsDir() || !want[name] {
			continue
		}
		if err := extract(f, filepath.Join(dir, name)); err != nil {
			return err
		}
		if name == exeName("xray") {
			found = true
		}
	}
	if !found {
		return errors.New("xray binary not found inside the zip")
	}
	return nil
}

func extract(f *zip.File, dst string) error {
	rc, err := f.Open()
	if err != nil {
		return err
	}
	defer rc.Close()
	tmp := dst + ".tmp"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, io.LimitReader(rc, 300<<20)); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	out.Close()
	_ = os.Remove(dst)
	return os.Rename(tmp, dst)
}

func copyFile(src, dst string, mode os.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dst + ".tmp"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	out.Close()
	_ = os.Remove(dst)
	return os.Rename(tmp, dst)
}

func manifestDirs() []struct{ name, dir string } {
	home, _ := os.UserHomeDir()
	var res []struct{ name, dir string }
	for i, b := range browsers {
		var root string
		switch runtime.GOOS {
		case "darwin":
			root = filepath.Join(home, "Library", "Application Support", filepath.FromSlash(b.macDir))
		default:
			root = filepath.Join(home, ".config", filepath.FromSlash(b.nixDir))
		}
		// Chrome always; the others only when they are installed.
		if _, err := os.Stat(root); err != nil && i != 0 {
			continue
		}
		res = append(res, struct{ name, dir string }{b.name, filepath.Join(root, "NativeMessagingHosts")})
	}
	return res
}

func runInstall(args []string) int {
	say := func(s string) { fmt.Println(s) }
	ids := []string{ExtensionID}
	xrayZip := ""
	for i := 1; i < len(args); i++ {
		switch args[i] {
		case "--id":
			if i+1 < len(args) {
				ids = append(ids, args[i+1])
				i++
			}
		case "--xray-zip":
			if i+1 < len(args) {
				xrayZip = args[i+1]
				i++
			}
		}
	}

	say("TabRay host " + Version + " - install")
	dir, err := installDir()
	if err != nil {
		say("ERROR: " + err.Error())
		return 1
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		say("ERROR: " + err.Error())
		return 1
	}

	// 1. copy this program into the install folder
	self, _ := os.Executable()
	hostPath := filepath.Join(dir, exeName("tabray-host"))
	if abs, _ := filepath.Abs(self); !sameFile(abs, hostPath) {
		if err := copyFile(self, hostPath, 0o755); err != nil {
			say("ERROR: cannot copy host (is Chrome using it? close Chrome and retry): " + err.Error())
			return 1
		}
	}
	say("Host:  " + hostPath)

	// 2. Xray-core: local zip > file next to the installer > already installed > download
	xrayPath := filepath.Join(dir, exeName("xray"))
	srcDir := filepath.Dir(self)
	switch {
	case xrayZip != "":
		err = unzipXray(xrayZip, dir)
	case fileExists(filepath.Join(srcDir, exeName("xray"))) && !sameFile(srcDir, dir):
		err = copyFile(filepath.Join(srcDir, exeName("xray")), xrayPath, 0o755)
		for _, n := range []string{"geoip.dat", "geosite.dat"} {
			if fileExists(filepath.Join(srcDir, n)) {
				_ = copyFile(filepath.Join(srcDir, n), filepath.Join(dir, n), 0o644)
			}
		}
	case fileExists(xrayPath):
		say("Xray:  already installed")
	default:
		if z := findLocalZip(srcDir); z != "" {
			say("Using " + z)
			err = unzipXray(z, dir)
		} else {
			err = downloadXray(dir, say)
		}
	}
	xrayOK := err == nil && fileExists(xrayPath)
	if xrayOK {
		say("Xray:  " + xrayPath + " " + xrayVersion(xrayPath))
	} else {
		say("WARNING: Xray-core is not installed: " + fmt.Sprint(err))
		if n, e := xrayAssetName(); e == nil {
			say("  Download " + n + " from https://github.com/XTLS/Xray-core/releases")
			say("  put the zip next to this installer and run it again.")
		}
	}

	// 3. native messaging manifest
	origins := []string{}
	for _, id := range ids {
		origins = append(origins, "chrome-extension://"+id+"/")
	}
	manifest, _ := json.MarshalIndent(M{
		"name":            HostName,
		"description":     "TabRay - runs Xray-core for the TabRay extension",
		"path":            hostPath,
		"type":            "stdio",
		"allowed_origins": origins,
	}, "", "  ")

	if runtime.GOOS == "windows" {
		mpath := filepath.Join(dir, HostName+".json")
		if err := os.WriteFile(mpath, manifest, 0o644); err != nil {
			say("ERROR: " + err.Error())
			return 1
		}
		for _, b := range browsers {
			key := `HKCU\Software\` + b.regKey + `\NativeMessagingHosts\` + HostName
			out, err := exec.Command("reg", "add", key, "/ve", "/t", "REG_SZ", "/d", mpath, "/f").CombinedOutput()
			if err != nil {
				say("ERROR registering for " + b.name + ": " + strings.TrimSpace(string(out)))
				return 1
			}
			say("Registered for " + b.name)
		}
	} else {
		for _, d := range manifestDirs() {
			if err := os.MkdirAll(d.dir, 0o755); err != nil {
				say("ERROR: " + err.Error())
				return 1
			}
			if err := os.WriteFile(filepath.Join(d.dir, HostName+".json"), manifest, 0o644); err != nil {
				say("ERROR: " + err.Error())
				return 1
			}
			say("Registered for " + d.name)
		}
	}

	say("")
	if xrayOK {
		say("Done. Now reload the TabRay extension (or restart the browser).")
		return 0
	}
	say("Host installed, but Xray-core is still missing (see above).")
	return 1
}

func runUninstall() int {
	dir, err := installDir()
	if err != nil {
		fmt.Println("ERROR:", err)
		return 1
	}
	if runtime.GOOS == "windows" {
		for _, b := range browsers {
			key := `HKCU\Software\` + b.regKey + `\NativeMessagingHosts\` + HostName
			_ = exec.Command("reg", "delete", key, "/f").Run()
		}
	} else {
		for _, d := range manifestDirs() {
			_ = os.Remove(filepath.Join(d.dir, HostName+".json"))
		}
	}
	for _, n := range []string{exeName("xray"), "geoip.dat", "geosite.dat", "wintun.dll", HostName + ".json"} {
		_ = os.Remove(filepath.Join(dir, n))
	}
	_ = os.RemoveAll(filepath.Join(dir, "run"))
	self, _ := os.Executable()
	hostPath := filepath.Join(dir, exeName("tabray-host"))
	if !sameFile(self, hostPath) {
		_ = os.Remove(hostPath)
		_ = os.Remove(dir)
	}
	fmt.Println("TabRay host removed.")
	return 0
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func sameFile(a, b string) bool {
	sa, err1 := os.Stat(a)
	sb, err2 := os.Stat(b)
	return err1 == nil && err2 == nil && os.SameFile(sa, sb)
}

func findLocalZip(dir string) string {
	m, _ := filepath.Glob(filepath.Join(dir, "Xray-*.zip"))
	if len(m) > 0 {
		return m[0]
	}
	return ""
}
