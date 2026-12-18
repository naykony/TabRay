//go:build !windows && !linux

package main

import "os/exec"

func hideWindow(cmd *exec.Cmd) {}
