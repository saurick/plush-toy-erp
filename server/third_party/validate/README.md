# protoc-gen-validate 说明 / protoc-gen-validate (PGV)

本目录的 `validate.proto` 定义 Protobuf 消息、字段和单选项的校验注解，来源为 [Envoy protoc-gen-validate](https://github.com/envoyproxy/protoc-gen-validate)。

<!-- dev-docs:overview -->

| 要查什么 | 位置与用途 |
| --- | --- |
| 校验注解 | `validate.proto` 定义可加在消息、字段和单选项上的规则 |
| 定义怎样进入生成 | `server/Makefile` 的 Protobuf 入口把 `third_party` 加入搜索路径 |

服务端 `Makefile` 的 Protobuf 生成命令通过 `--proto_path=./third_party` 解析该定义。
