// TabRay native messaging host.
//
// Chrome starts this program when the extension connects, and talks to it over
// stdin/stdout (4-byte little-endian length + JSON). The host runs Xray-core as
// a child process that listens on a local SOCKS5 port, and measures latency.
// When Chrome closes the pipe the host stops Xray and exits.
package main

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"sync"
	"syscall"
)

const (
	Version     = "1.0.0"
	HostName    = "com.tabray.host"
	ExtensionID = "bmcplocmhfiichjfpepjngaodaifedab"
)

type TestItem struct {
	Key    string          `json:"key"`
	Host   string          `json:"host"`
	Port   int             `json:"port"`
	Config json.RawMessage `json:"config"`
}

type Request struct {
	ID      int             `json:"id"`
	Cmd     string          `json:"cmd"`
	Config  json.RawMessage `json:"config"`
	Port    int             `json:"port"`
	Items   []TestItem      `json:"items"`
	URL     string          `json:"url"`
	Timeout int             `json:"timeout"`
}

type M map[string]any

var outMu sync.Mutex

func send(v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	outMu.Lock()
	defer outMu.Unlock()
	_ = binary.Write(os.Stdout, binary.LittleEndian, uint32(len(b)))
	_, _ = os.Stdout.Write(b)
}

func reply(id int, err error, extra M) {
	m := M{"id": id, "ok": err == nil}
	if err != nil {
		m["error"] = err.Error()
	}
	for k, v := range extra {
		m[k] = v
	}
	send(m)
}

func readMsg(r io.Reader) ([]byte, error) {
	var n uint32
	if err := binary.Read(r, binary.LittleEndian, &n); err != nil {
		return nil, err
	}
	if n > 32<<20 {
		return nil, errors.New("message too large")
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}
	return buf, nil
}

func main() {
	args := os.Args[1:]
	for _, a := range args {
		if strings.HasPrefix(a, "chrome-extension://") {
			serve()
			return
		}
	}
	cmd := "install"
	if len(args) > 0 {
		cmd = args[0]
	}
	code := 0
	switch cmd {
	case "install":
		code = runInstall(args)
	case "uninstall":
		code = runUninstall()
	case "serve":
		serve()
		return
	case "version", "--version", "-v":
		fmt.Println("tabray-host", Version)
		return
	default:
		fmt.Println("usage: tabray-host [install [--xray-zip FILE] [--id EXTENSION_ID] | uninstall | version]")
		code = 2
	}
	// Started by double-click on Windows: keep the window open.
	if runtime.GOOS == "windows" && len(args) == 0 {
		fmt.Print("\nPress Enter to close...")
		_, _ = fmt.Scanln()
	}
	os.Exit(code)
}

func serve() {
	core := &Core{}
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-sig
		core.Stop()
		os.Exit(0)
	}()

	for {
		raw, err := readMsg(os.Stdin)
		if err != nil {
			break // Chrome closed the pipe
		}
		var req Request
		if err := json.Unmarshal(raw, &req); err != nil {
			continue
		}
		go handle(core, req)
	}
	core.Stop()
}

func handle(core *Core, req Request) {
	defer func() {
		if r := recover(); r != nil {
			reply(req.ID, fmt.Errorf("internal error: %v", r), nil)
		}
	}()
	switch req.Cmd {
	case "hello":
		reply(req.ID, nil, hostInfo(core))
	case "start":
		port, err := core.Start(req.Config, req.Port)
		reply(req.ID, err, M{"port": port, "logs": core.Logs()})
	case "stop":
		core.Stop()
		reply(req.ID, nil, nil)
	case "status":
		reply(req.ID, nil, core.Status())
	case "logs":
		reply(req.ID, nil, M{"logs": core.Logs()})
	case "tcping":
		runTCPing(req)
		reply(req.ID, nil, nil)
	case "urltest":
		err := runURLTest(req)
		reply(req.ID, err, nil)
	case "installCore":
		path, _ := findXray()
		if path == "" {
			dir, err := installDir()
			if err == nil {
				err = downloadXray(dir, func(string) {})
			}
			if err != nil {
				reply(req.ID, err, nil)
				return
			}
		}
		reply(req.ID, nil, hostInfo(core))
	default:
		reply(req.ID, fmt.Errorf("unknown command %q", req.Cmd), nil)
	}
}

func hostInfo(core *Core) M {
	path, _ := findXray()
	info := M{
		"version": Version,
		"os":      runtime.GOOS,
		"arch":    runtime.GOARCH,
		"xray":    path != "",
	}
	if path != "" {
		info["xrayPath"] = path
		info["xrayVersion"] = xrayVersion(path)
	}
	for k, v := range core.Status() {
		info[k] = v
	}
	return info
}
