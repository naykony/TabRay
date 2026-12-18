//go:build linux

package main

import (
	"os/exec"
	"syscall"
)

// hideWindow (Linux): make the kernel kill Xray if the host dies.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL}
}
