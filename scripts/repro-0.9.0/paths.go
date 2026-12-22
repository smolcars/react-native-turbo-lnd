// This Go -toolexec wrapper maps source locations to those recorded by the
// historical Android binary. It never edits the source or the linked library.
package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func main() {
	tool, args := os.Args[1], os.Args[2:]
	switch strings.TrimSuffix(filepath.Base(tool), ".exe") {
	case "compile", "asm":
		for i := 0; i+1 < len(args); i++ {
			if args[i] == "-trimpath" {
				args[i+1] += ";" + os.Getenv("BLIXT_PATH_MAP")
				break
			}
		}
	case "link":
		// The Go linker records the default runtime.GOROOT separately.
		os.Setenv("GOROOT", os.Getenv("BLIXT_ORIGINAL_GOROOT"))
	}
	cmd := exec.Command(tool, args...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		if e, ok := err.(*exec.ExitError); ok {
			os.Exit(e.ExitCode())
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
