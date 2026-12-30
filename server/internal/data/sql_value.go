package data

func optionalSQLValue[T any](value *T) any {
	if value == nil {
		return nil
	}
	return *value
}

// replaceOptional 用于整字段覆盖。nil 清空旧值，非 nil 的零值照常写入。
// 直接调用 Ent 更新器，保留各字段自身的重置逻辑。
func replaceOptional[T, B any](value *T, set func(T) B, clear func() B) {
	if value == nil {
		clear()
		return
	}
	set(*value)
}
