// A stand-in for Xray used only by the tests: it opens the SOCKS5 inbound from
// the config and connects straight to the target (no tunnel).
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "version" {
		fmt.Println("Xray 0.0.0-mock (test)")
		return
	}
	var cfg struct {
		Inbounds  []struct{ Port int } `json:"inbounds"`
		Outbounds []struct {
			Protocol string `json:"protocol"`
		} `json:"outbounds"`
	}
	data, err := os.ReadFile(os.Args[3])
	if err != nil || json.Unmarshal(data, &cfg) != nil || len(cfg.Inbounds) == 0 {
		fmt.Println("mock: bad config")
		os.Exit(23)
	}
	if len(cfg.Outbounds) > 0 && cfg.Outbounds[0].Protocol == "broken" {
		fmt.Println("Failed to start: unknown protocol broken")
		os.Exit(23)
	}
	l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", cfg.Inbounds[0].Port))
	if err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
	fmt.Println("mock xray started on", cfg.Inbounds[0].Port)
	for {
		c, err := l.Accept()
		if err != nil {
			return
		}
		go serve(c)
	}
}

func serve(c net.Conn) {
	defer c.Close()
	b := make([]byte, 300)
	if _, err := io.ReadFull(c, b[:2]); err != nil {
		return
	}
	io.ReadFull(c, b[:int(b[1])])
	c.Write([]byte{5, 0})
	if _, err := io.ReadFull(c, b[:4]); err != nil {
		return
	}
	var host string
	switch b[3] {
	case 1:
		io.ReadFull(c, b[:4])
		host = net.IP(b[:4]).String()
	case 4:
		io.ReadFull(c, b[:16])
		host = net.IP(b[:16]).String()
	case 3:
		io.ReadFull(c, b[:1])
		n := int(b[0])
		io.ReadFull(c, b[:n])
		host = string(b[:n])
	}
	io.ReadFull(c, b[:2])
	port := int(b[0])<<8 | int(b[1])
	fmt.Println("mock: connect", host, port)
	// test hook: every *.tabray.test name maps to this machine
	if len(host) > 12 && host[len(host)-12:] == ".tabray.test" {
		host = "127.0.0.1"
	}
	t, err := net.Dial("tcp", net.JoinHostPort(host, fmt.Sprint(port)))
	if err != nil {
		c.Write([]byte{5, 5, 0, 1, 0, 0, 0, 0, 0, 0})
		return
	}
	defer t.Close()
	c.Write([]byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0})
	go io.Copy(t, c)
	io.Copy(c, t)
}
