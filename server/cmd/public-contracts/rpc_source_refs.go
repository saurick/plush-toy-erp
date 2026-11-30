package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"sort"
)

type rpcSourceRef struct {
	Path   string `json:"path"`
	Symbol string `json:"symbol"`
}

type rpcSourceDeclaration struct {
	start, end token.Pos
	symbol     string
}

type rpcSourceFile struct {
	path         string
	declarations []rpcSourceDeclaration
}

func rpcReceiverName(receiver ast.Expr) string {
	switch expr := receiver.(type) {
	case *ast.StarExpr:
		return rpcReceiverName(expr.X)
	case *ast.IndexExpr:
		return rpcReceiverName(expr.X)
	case *ast.IndexListExpr:
		return rpcReceiverName(expr.X)
	default:
		return rpcInspectionName(receiver)
	}
}

func (r *rpcShapeReader) parseSourceFile(path string) (*ast.File, error) {
	file, err := parser.ParseFile(r.positions, path, nil, 0)
	if err != nil {
		return nil, err
	}
	relative, err := filepath.Rel(r.root, path)
	if err != nil {
		return nil, err
	}
	source := rpcSourceFile{path: filepath.ToSlash(relative)}
	add := func(node ast.Node, symbol string) {
		source.declarations = append(source.declarations, rpcSourceDeclaration{node.Pos(), node.End(), symbol})
	}
	for _, decl := range file.Decls {
		switch d := decl.(type) {
		case *ast.FuncDecl:
			symbol := d.Name.Name
			if d.Recv != nil {
				symbol = rpcReceiverName(d.Recv.List[0].Type) + "." + symbol
			}
			add(d, symbol)
		case *ast.GenDecl:
			for _, spec := range d.Specs {
				switch s := spec.(type) {
				case *ast.TypeSpec:
					add(s, s.Name.Name)
				case *ast.ValueSpec:
					for i, name := range s.Names {
						if i < len(s.Values) {
							add(s.Values[i], name.Name)
						}
					}
				}
			}
		}
	}
	r.sourceFiles[r.positions.File(file.Pos())] = source
	return file, nil
}

func (r *rpcShapeReader) ref(node ast.Node) rpcSourceRef {
	pos := node.Pos()
	file := r.sourceFiles[r.positions.File(pos)]
	// Positions only select the enclosing declaration in the current AST.
	i := sort.Search(len(file.declarations), func(i int) bool {
		return pos < file.declarations[i].end
	})
	if i == len(file.declarations) || pos < file.declarations[i].start {
		return rpcSourceRef{}
	}
	return rpcSourceRef{Path: file.path, Symbol: file.declarations[i].symbol}
}
