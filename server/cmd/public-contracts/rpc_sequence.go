package main

import (
	"go/ast"
	"slices"
	"strings"
)

// 只记录静态可解析的跨层边界，重复经过同一目标的条件分支合并为一个候选。
// 不采集实参、局部变量、查询内容，也不据此推断事务和实际执行结果。
type rpcCallSequence struct {
	Checks []string          `json:"checks,omitempty"`
	Calls  []rpcBoundaryCall `json:"calls,omitempty"`
	Result string            `json:"result"`
}

type rpcBoundaryCall struct {
	Target string   `json:"target"`
	Access []string `json:"access,omitempty"`
}

func (s *rpcCallSequence) addCheck(name string) {
	if !slices.Contains(s.Checks, name) {
		s.Checks = append(s.Checks, name)
	}
}

func (r *rpcShapeReader) recordCall(receiver, name string, fn rpcShapeFunction) {
	receiver = strings.TrimPrefix(receiver, "*")
	if fn.pkg != "biz" || !strings.HasPrefix(receiver, "biz.") || !strings.HasSuffix(receiver, "Usecase") {
		return
	}
	target := strings.TrimPrefix(receiver, "biz.") + "." + name
	for _, call := range r.sequence.Calls {
		if call.Target == target {
			return
		}
	}
	call := rpcBoundaryCall{Target: target}
	// 只取当前方法对已声明仓储接口的直接调用，不展开回调或跨方法猜测。
	if fn.fn.Body != nil && fn.fn.Recv != nil && len(fn.fn.Recv.List[0].Names) == 1 {
		self := fn.fn.Recv.List[0].Names[0]
		ast.Inspect(fn.fn.Body, func(node ast.Node) bool {
			switch x := node.(type) {
			case *ast.FuncLit:
				return false
			case *ast.CallExpr:
				sel, ok := x.Fun.(*ast.SelectorExpr)
				if !ok {
					return true
				}
				field, ok := sel.X.(*ast.SelectorExpr)
				if !ok {
					return true
				}
				id, ok := field.X.(*ast.Ident)
				if !ok || id.Obj != self.Obj || id.Name != self.Name {
					return true
				}
				typ := strings.TrimPrefix(r.selector(r.typed(receiver), field.Sel.Name).Go, "*")
				if _, ok := r.types[typ].(*ast.InterfaceType); !ok || !strings.HasSuffix(typ, "Repo") {
					return true
				}
				if _, found := r.method(typ, sel.Sel.Name); found {
					method := strings.TrimPrefix(typ, "biz.") + "." + sel.Sel.Name
					if !slices.Contains(call.Access, method) {
						call.Access = append(call.Access, method)
					}
				}
			}
			return true
		})
	}
	r.sequence.Calls = append(r.sequence.Calls, call)
}
