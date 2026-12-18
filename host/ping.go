package main

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

func shortErr(err error) string {
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		return "timeout"
	}
	s := err.Error()
	if len(s) > 160 {
		s = s[:160]
	}
	return s
}

// runTCPing measures the TCP handshake time to each server (DNS excluded).
func runTCPing(req Request) {
	timeout := time.Duration(req.Timeout) * time.Millisecond
	if timeout <= 0 {
		timeout = 3 * time.Second
	}
	sem := make(chan struct{}, 16)
	var wg sync.WaitGroup
	for _, it := range req.Items {
		wg.Add(1)
		sem <- struct{}{}
		go func(it TestItem) {
			defer wg.Done()
			defer func() { <-sem }()
			ms, err := tcping(it.Host, it.Port, timeout)
			ev := M{"event": "test", "kind": "tcp", "key": it.Key, "req": req.ID}
			if err != nil {
				ev["error"] = shortErr(err)
			} else {
				ev["ms"] = ms
			}
			send(ev)
		}(it)
	}
	wg.Wait()
}

func tcping(host string, port int, timeout time.Duration) (int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return 0, err
	}
	if len(ips) == 0 {
		return 0, errors.New("no address")
	}
	best := -1
	var lastErr error
	for i := 0; i < 2; i++ {
		t := time.Now()
		c, err := net.DialTimeout("tcp", net.JoinHostPort(ips[0].IP.String(), strconv.Itoa(port)), timeout)
		if err != nil {
			lastErr = err
			break
		}
		ms := int(time.Since(t).Milliseconds())
		c.Close()
		if ms < 1 {
			ms = 1
		}
		if best < 0 || ms < best {
			best = ms
		}
	}
	if best < 0 {
		return 0, lastErr
	}
	return best, nil
}

// runURLTest starts a temporary Xray for each config and times a real HTTPS
// request through it ("real delay").
func runURLTest(req Request) error {
	if _, err := findXray(); err != nil {
		return err
	}
	url := req.URL
	if url == "" {
		url = "https://www.gstatic.com/generate_204"
	}
	timeout := time.Duration(req.Timeout) * time.Millisecond
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	for _, it := range req.Items {
		wg.Add(1)
		sem <- struct{}{}
		go func(it TestItem) {
			defer wg.Done()
			defer func() { <-sem }()
			ms, err := urlTest(it, url, timeout)
			ev := M{"event": "test", "kind": "url", "key": it.Key, "req": req.ID}
			if err != nil {
				ev["error"] = shortErr(err)
			} else {
				ev["ms"] = ms
			}
			send(ev)
		}(it)
	}
	wg.Wait()
	return nil
}

func urlTest(it TestItem, url string, timeout time.Duration) (int, error) {
	p, err := launch(it.Config, 0, 6*time.Second)
	if err != nil {
		return 0, err
	}
	defer p.kill()
	return timeThroughSocks(p.port, url, timeout)
}

func timeThroughSocks(port int, url string, timeout time.Duration) (int, error) {
	tr := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			return socks5Dial(ctx, fmt.Sprintf("127.0.0.1:%d", port), addr)
		},
		TLSClientConfig:   &tls.Config{MinVersion: tls.VersionTLS12},
		DisableKeepAlives: true,
	}
	defer tr.CloseIdleConnections()
	client := &http.Client{Transport: tr, Timeout: timeout}
	t := time.Now()
	resp, err := client.Get(url)
	if err != nil {
		return 0, err
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	resp.Body.Close()
	if resp.StatusCode >= 500 {
		return 0, fmt.Errorf("http %d", resp.StatusCode)
	}
	ms := int(time.Since(t).Milliseconds())
	if ms < 1 {
		ms = 1
	}
	return ms, nil
}

// socks5Dial is a minimal SOCKS5 CONNECT client. The host name is sent to the
// proxy unresolved, so no DNS lookup happens locally.
func socks5Dial(ctx context.Context, proxy, target string) (net.Conn, error) {
	host, portStr, err := net.SplitHostPort(target)
	if err != nil {
		return nil, err
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || len(host) > 255 {
		return nil, errors.New("bad target")
	}
	var d net.Dialer
	c, err := d.DialContext(ctx, "tcp", proxy)
	if err != nil {
		return nil, err
	}
	if dl, ok := ctx.Deadline(); ok {
		_ = c.SetDeadline(dl)
	}
	fail := func(e error) (net.Conn, error) { c.Close(); return nil, e }

	if _, err := c.Write([]byte{5, 1, 0}); err != nil {
		return fail(err)
	}
	buf := make([]byte, 262)
	if _, err := io.ReadFull(c, buf[:2]); err != nil {
		return fail(err)
	}
	if buf[0] != 5 || buf[1] != 0 {
		return fail(errors.New("socks: auth rejected"))
	}
	reqb := []byte{5, 1, 0, 3, byte(len(host))}
	reqb = append(reqb, host...)
	reqb = append(reqb, byte(port>>8), byte(port))
	if _, err := c.Write(reqb); err != nil {
		return fail(err)
	}
	if _, err := io.ReadFull(c, buf[:4]); err != nil {
		return fail(err)
	}
	if buf[1] != 0 {
		return fail(fmt.Errorf("socks: connect failed (%d)", buf[1]))
	}
	n := 0
	switch buf[3] {
	case 1:
		n = 4
	case 4:
		n = 16
	case 3:
		if _, err := io.ReadFull(c, buf[:1]); err != nil {
			return fail(err)
		}
		n = int(buf[0])
	default:
		return fail(errors.New("socks: bad reply"))
	}
	if _, err := io.ReadFull(c, buf[:n+2]); err != nil {
		return fail(err)
	}
	_ = c.SetDeadline(time.Time{})
	return c, nil
}
