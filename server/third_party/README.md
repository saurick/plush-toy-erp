# 第三方代码说明 / third_party

服务端 Protobuf 生成时从此目录解析第三方定义。当前存放[校验扩展定义](validate/README.md)，生成入口见[服务端说明](../README.md)。

<!-- dev-docs:overview -->

```mermaid
flowchart TB
  accTitle: 服务端第三方 Protobuf 定义的引用关系
  definitions["third_party 校验定义"] -->|protoc 搜索路径| generation["服务端 Protobuf 生成"]
  generation --> config["make config · 内部配置"]
  generation --> api["make api · API 与接口文档"]
```
