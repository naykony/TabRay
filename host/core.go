package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// ---------- log ring ----------

type ring struct {
	mu    sync.Mutex
	lines []string
}

func (r *ring) add(s string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.lines = append(r.lines, s)
	if len(r.lines) > 300 {
		r.lines = r.lines[len(r.lines)-300:]
	}
}

func (r *ring) get() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]string{}, r.lines...)
}

func (r *ring) tail(n int) string {
	l := r.get()
	if len(l) > n {
		l = l[len(l)-n:]
	}
	return strings.Join(l, "\n")
}

// ---------- paths ----------

func exeName(base string) string {
	if runtime.GOOS == "windows" {
		return base + ".exe"
	}
	return base
}

func installDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "TabRay"), nil
}

func selfDir() string {
	exe, err := os.Executable()
	if err != nil {
		return "."
	}
	if real, err := filepath.EvalSymlinks(exe); err == nil {
		exe = real
	}
	return filepath.Dir(exe)
}

func findXray() (string, error) {
	var cands []string
	if p := os.Getenv("TABRAY_XRAY"); p != "" {
		cands = append(cands, p)
	}
	cands = append(cands, filepath.Join(selfDir(), exeName("xray")))
	if d, err := installDir(); err == nil {
		cands = append(cands, filepath.Join(d, exeName("xray")))
	}
	for _, c := range cands {
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c, nil
		}
	}
	if p, err := exec.LookPath("xray"); err == nil {
		return p, nil
	}
	return "", errors.New("xray core not found")
}

var (
	verMu    sync.Mutex
	verCache = map[string]string{}
)

func xrayVersion(path string) string {
	verMu.Lock()
	defer verMu.Unlock()
	if v, ok := verCache[path]; ok {
		return v
	}
	cmd := exec.Command(path, "version")
	hideWindow(cmd)
	out, err := cmd.Output()
	v := ""
	if err == nil {
		f := strings.Fields(string(out))
		if len(f) >= 2 {
			v = f[1]
		}
	}
	verCache[path] = v
	return v
}

// ---------- xray process ----------

type proc struct {
	cmd     *exec.Cmd
	port    int
	cfgPath string
	logs    *ring
	done    chan struct{}
}

func freePort(preferred int) (int, error) {
	if preferred > 0 && preferred < 65536 {
		if l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", preferred)); err == nil {
			l.Close()
			return preferred, nil
		}
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port, nil
}

// buildConfig forces the only inbound to be a local, loopback-only SOCKS5 listener.
func buildConfig(raw json.RawMessage, port int) ([]byte, error) {
	var cfg map[string]any
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, fmt.Errorf("bad config: %w", err)
	}
	if _, ok := cfg["outbounds"]; !ok {
		return nil, errors.New("bad config: no outbounds")
	}
	cfg["inbounds"] = []any{map[string]any{
		"tag":      "socks-in",
		"listen":   "127.0.0.1",
		"port":     port,
		"protocol": "socks",
		"settings": map[string]any{"auth": "noauth", "udp": true},
	}}
	if _, ok := cfg["log"]; !ok {
		cfg["log"] = map[string]any{"loglevel": "warning"}
	}
	delete(cfg, "api")
	return json.Marshal(cfg)
}

func launch(raw json.RawMessage, preferredPort int, wait time.Duration) (*proc, error) {
	xray, err := findXray()
	if err != nil {
		return nil, err
	}
	port, err := freePort(preferredPort)
	if err != nil {
		return nil, err
	}
	data, err := buildConfig(raw, port)
	if err != nil {
		return nil, err
	}
	dir, err := installDir()
	if err != nil {
		return nil, err
	}
	runDir := filepath.Join(dir, "run")
	if err := os.MkdirAll(runDir, 0o700); err != nil {
		return nil, err
	}
	cfgPath := filepath.Join(runDir, fmt.Sprintf("cfg-%d-%d.json", os.Getpid(), port))
	if err := os.WriteFile(cfgPath, data, 0o600); err != nil {
		return nil, err
	}

	cmd := exec.Command(xray, "run", "-c", cfgPath)
	cmd.Env = append(os.Environ(), "XRAY_LOCATION_ASSET="+filepath.Dir(xray))
	hideWindow(cmd)
	pr, pw := io.Pipe()
	cmd.Stdout = pw
	cmd.Stderr = pw
	p := &proc{cmd: cmd, port: port, cfgPath: cfgPath, logs: &ring{}, done: make(chan struct{})}
	go func() {
		sc := bufio.NewScanner(pr)
		sc.Buffer(make([]byte, 64*1024), 1024*1024)
		for sc.Scan() {
			p.logs.add(sc.Text())
		}
	}()
	if err := cmd.Start(); err != nil {
		pw.Close()
		os.Remove(cfgPath)
		return nil, err
	}
	go func() {
		_ = cmd.Wait()
		pw.Close()
		os.Remove(cfgPath)
		close(p.done)
	}()

	deadline := time.Now().Add(wait)
	for {
		select {
		case <-p.done:
			msg := p.logs.tail(6)
			if msg == "" {
				msg = "no output"
			}
			return nil, fmt.Errorf("xray exited: %s", msg)
		default:
		}
		c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond)
		if err == nil {
			c.Close()
			return p, nil
		}
		if time.Now().After(deadline) {
			p.kill()
			return nil, errors.New("xray did not start in time")
		}
		time.Sleep(80 * time.Millisecond)
	}
}

func (p *proc) kill() {
	if p.cmd.Process != nil {
		_ = p.cmd.Process.Kill()
	}
	select {
	case <-p.done:
	case <-time.After(3 * time.Second):
	}
}

// ---------- the main (connected) core ----------

type Core struct {
	mu      sync.Mutex
	p       *proc
	started time.Time
}

func (c *Core) Start(raw json.RawMessage, port int) (int, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.p != nil {
		old := c.p
		c.p = nil
		old.kill()
	}
	if port == 0 {
		port = 10808
	}
	p, err := launch(raw, port, 10*time.Second)
	if err != nil {
		return 0, err
	}
	c.p = p
	c.started = time.Now()
	go func() {
		<-p.done
		c.mu.Lock()
		unexpected := c.p == p
		if unexpected {
			c.p = nil
		}
		c.mu.Unlock()
		if unexpected {
			send(M{"event": "exited", "port": p.port, "log": p.logs.tail(8)})
		}
	}()
	return p.port, nil
}

func (c *Core) Stop() {
	c.mu.Lock()
	p := c.p
	c.p = nil
	c.mu.Unlock()
	if p != nil {
		p.kill()
	}
}

func (c *Core) Status() M {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.p == nil {
		return M{"running": false}
	}
	return M{"running": true, "port": c.p.port, "since": c.started.UnixMilli()}
}

func (c *Core) Logs() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.p == nil {
		return []string{}
	}
	return c.p.logs.get()
}
