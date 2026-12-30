//go:build ignore

// Parse only the supplied source bytes. Never load packages or execute test files.
package main

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"strings"
	"unicode"
	"unicode/utf8"
)

func valid(fn *ast.FuncDecl, testing string) bool {
	if fn.Recv != nil || fn.Body == nil || fn.Type.TypeParams != nil || fn.Type.Results.NumFields() != 0 || fn.Type.Params.NumFields() != 1 {
		return false
	}
	p, ok := fn.Type.Params.List[0].Type.(*ast.StarExpr)
	if !ok {
		return false
	}
	s, ok := p.X.(*ast.SelectorExpr)
	if !ok {
		return false
	}
	id, ok := s.X.(*ast.Ident)
	if !ok || id.Name != testing {
		return false
	}
	prefix := map[string]string{"T": "Test", "F": "Fuzz"}[s.Sel.Name]
	tail, ok := strings.CutPrefix(fn.Name.Name, prefix)
	r, _ := utf8.DecodeRuneInString(tail)
	return ok && prefix != "" && tail != "" && !unicode.IsLower(r)
}

func main() {
	var sources map[string]string
	if err := json.NewDecoder(os.Stdin).Decode(&sources); err != nil {
		panic(err)
	}
	out := map[string][]string{}
	for file, src := range sources {
		tree, err := parser.ParseFile(token.NewFileSet(), file, src, parser.SkipObjectResolution)
		if err != nil {
			panic(err)
		}
		out[file] = []string{}
		for _, imp := range tree.Imports {
			if imp.Path.Value != "\"testing\"" {
				continue
			}
			name := "testing"
			if imp.Name != nil {
				name = imp.Name.Name
			}
			for _, decl := range tree.Decls {
				if fn, ok := decl.(*ast.FuncDecl); ok && valid(fn, name) {
					out[file] = append(out[file], fn.Name.Name)
				}
			}
		}
	}
	if err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
		panic(err)
	}
}
