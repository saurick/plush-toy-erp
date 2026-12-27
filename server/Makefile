# Read-only Git queries in Make and child tools must not refresh the shared index.
export GIT_OPTIONAL_LOCKS := 0

GOHOSTOS:=$(shell go env GOHOSTOS)
# 数据模型与版本化迁移由 `make data` 生成；自定义迁移和目标执行边界见 docs/ent.md。
GOPATH:=$(shell go env GOPATH)
ATLAS_BIN ?= atlas
ATLAS_VERSION ?= v1.3.0
LOCAL_MIGRATION_LOCK := $(shell if command -v lockf >/dev/null 2>&1; then printf 'lockf -t 0'; else printf 'flock -n'; fi)

# ========================
# Git 信息（兼容在子目录执行 & 没有提交的情况）
# ========================
GIT_ROOT := $(shell git rev-parse --show-toplevel 2>/dev/null)

ifeq ($(GIT_ROOT),)
  VERSION       := local
  GIT_SHA       := local
  GIT_SHA_SHORT := local
  GIT_DIRTY     :=
else
  # 工作区是否有未提交改动（包含 staged/unstaged/未跟踪）
  GIT_DIRTY     := $(shell cd "$(GIT_ROOT)" 2>/dev/null && test -n "$$(git --no-optional-locks status --porcelain)" && echo "-local" || echo "")

  VERSION       := $(shell git -C "$(GIT_ROOT)" describe --tags --always 2>/dev/null || echo local)

  # 有 commit 就取 sha；如果仓库还没 commit（或异常）就 local
  GIT_SHA       := $(shell sh -c 'cd "$(GIT_ROOT)" && git rev-parse --verify HEAD >/dev/null 2>&1 && git rev-parse HEAD || echo local')$(GIT_DIRTY)
  GIT_SHA_SHORT := $(shell sh -c 'cd "$(GIT_ROOT)" && git rev-parse --verify HEAD >/dev/null 2>&1 && git rev-parse --short=8 HEAD || echo local')$(GIT_DIRTY)
endif

BUILD_TIME ?= $(shell date +"%Y%m%dT%H%M%S")
IMAGE_TAG  := $(BUILD_TIME)-$(GIT_SHA_SHORT)
# Docker daemon 由 Docker CLI 选择，镜像仓库前缀独立指定。
IMAGE_REGISTRY ?=
IMAGE_NAME = $(if $(IMAGE_REGISTRY),$(IMAGE_REGISTRY)/)plush-toy-erp-server

ifeq ($(GOHOSTOS), windows)
	Git_Bash=$(subst \,/,$(subst cmd\,bin\bash.exe,$(dir $(shell where git))))
	INTERNAL_PROTO_FILES=$(shell $(Git_Bash) -c "find internal -name *.proto")
	API_PROTO_FILES=$(shell $(Git_Bash) -c "find api -name *.proto")
else
	INTERNAL_PROTO_FILES=$(shell find internal -name *.proto)
	API_PROTO_FILES=$(shell find api -name *.proto)
endif

.PHONY: init
# init env
init:
	go install google.golang.org/protobuf/cmd/protoc-gen-go@latest
	go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@latest
	go install github.com/go-kratos/kratos/cmd/kratos/v2@latest
	go install github.com/go-kratos/kratos/cmd/protoc-gen-go-http/v2@latest
	go install github.com/google/gnostic/cmd/protoc-gen-openapi@latest
	go install github.com/google/wire/cmd/wire@latest

.PHONY: config
# generate internal proto
config:
	protoc --proto_path=./internal \
	       --proto_path=./third_party \
 	       --go_out=paths=source_relative:./internal \
	       $(INTERNAL_PROTO_FILES)

# 自动收集 api 目录下所有 .proto 文件
API_PROTO_FILES := $(shell find api -name '*.proto')

# api：使用 protoc 一次性生成
#   - Go 结构体 (*.pb.go)
#   - gRPC 接口代码 (*_grpc.pb.go)
#   - gRPC-Gateway 反向代理 (*_gw.go)，rest -> grpc
#   - Kratos HTTP Handler (*_http.pb.go)
#   - OpenAPI / Swagger 文档 (swagger.json)
.PHONY: api
api:
	@echo ">>> Generating proto files..."
	protoc --proto_path=. \
	       --proto_path=./third_party \
	       --go_out=paths=source_relative:. \
	       --go-grpc_out=paths=source_relative:. \
	       --grpc-gateway_out=paths=source_relative:. \
	       --go-http_out=paths=source_relative:. \
	       --openapiv2_out . \
	       $(API_PROTO_FILES)

.PHONY: build
# build
build:
	mkdir -p bin/ && go build -ldflags "-X main.Version=$(VERSION)" -o ./bin/ ./...

.PHONY: production_preflight
production_preflight:
	@cd "$(GIT_ROOT)" && bash scripts/deploy/production-preflight.sh --env-file server/deploy/compose/prod/.env

.PHONY: build_linux
build_linux:
	mkdir -p bin/ && GOOS=linux GOARCH=amd64 go build -ldflags "-X main.Version=$(VERSION)" -o ./bin/ ./...

.PHONY: generate
# 只按当前模块依赖生成。整理或调整依赖需要单独执行。
generate:
	go generate ./...

.PHONY: deps_tidy wire_upgrade
deps_tidy:
	go mod tidy

wire_upgrade:
	@printf '%s\n' "$$WIRE_VERSION" | grep -Eq '^v[0-9]+[.][0-9]+[.][0-9]+$$' || { echo "请用 WIRE_VERSION=v主.次.修订 指定 Wire 版本"; exit 1; }
	go get "github.com/google/wire/cmd/wire@$$WIRE_VERSION"

.PHONY: validate
# generate validate proto
validate:
	protoc --proto_path=. \
           --proto_path=./third_party \
           --go_out=paths=source_relative:. \
           --validate_out=paths=source_relative,lang=go:. \
           $(API_PROTO_FILES)

.PHONY: all
# generate all
all:
	$(MAKE) api
	$(MAKE) config
	$(MAKE) generate

.PHONY: atlas_check ent_migrate
atlas_check:
	@command -v "$(ATLAS_BIN)" >/dev/null 2>&1 || { \
		echo "ERROR: 未找到 Atlas；请按项目 CI 固定版本安装 $(ATLAS_VERSION)"; \
		exit 1; \
	}
	@"$(ATLAS_BIN)" version 2>&1 | grep -Eq '(^|[[:space:]])$(ATLAS_VERSION)([[:space:]]|$$)' || { \
		echo "ERROR: Atlas 版本必须是 $(ATLAS_VERSION)"; \
		exit 1; \
	}

# 生成 migration（仅生成，不执行）
ent_migrate: atlas_check
	"$(ATLAS_BIN)" migrate diff migrate \
		--dir "file://internal/data/model/migrate" \
		--to "ent://internal/data/model/schema" \
		--dev-url "docker://postgres/18.6/dev?search_path=public"

# 重新计算迁移目录校验，如果改了 migration 的 sql 文件，必须重新计算校验，否则migrate_apply会报错，提示Error: checksum mismatch
.PHONY: migrate_hash
migrate_hash: atlas_check
	@if { git --no-optional-locks -c diff.autoRefreshIndex=false diff --exit-code --name-only -- internal/data/model/migrate; git --no-optional-locks -c diff.autoRefreshIndex=false diff --cached --name-only -- internal/data/model/migrate; } | grep -E '\.sql$$' | grep -q .; then \
		echo "ERROR: 已跟踪 migration SQL 不可改写；请先恢复历史 SQL，migrate_hash 只用于新增 custom migration"; \
		exit 1; \
	fi
	"$(ATLAS_BIN)" migrate hash --dir "file://internal/data/model/migrate"

MIGRATE_TARGET_CONFIRM_FROM_COMMAND_ENV := $(MIGRATE_TARGET_CONFIRM)
MIGRATE_CONFIRM_FROM_COMMAND_ENV := $(MIGRATE_CONFIRM)
MIGRATE_MAINTENANCE_CONFIRM_FROM_COMMAND_ENV := $(MIGRATE_MAINTENANCE_CONFIRM)
MIGRATE_OPERATION_ID_FROM_COMMAND_ENV := $(MIGRATE_OPERATION_ID)
MIGRATE_OPERATION_CONFIRM_FROM_COMMAND_ENV := $(MIGRATE_OPERATION_CONFIRM)

# server/.env 由使用它的命令按白名单读取。数据库目标和迁移确认只取显式输入。
.PHONY: migrate_check migrate migrate_prepare migrate_execute migrate_status migrate_audit migrate_plan migrate_apply
# 检查当前工作区的迁移链路合同；不要求提交，不连接目标库。
migrate_check:
	@node ../scripts/qa/migration-contracts.mjs

# 登记共享开发库：常规升级自动完成备份演练、迁移、读回和重启，超出范围才需确认。
migrate:
	@LOCAL_MIGRATION_WORKFLOW_MODE=run \
		LOCAL_MIGRATION_OPERATION_ID="" \
		LOCAL_MIGRATION_OPERATION_CONFIRM="" \
		node ../scripts/local-migration-workflow.mjs

# 非交互环境显式准备；成功只表示 ready 且 writes=0，不表示已迁移。
migrate_prepare:
	@LOCAL_MIGRATION_WORKFLOW_MODE=prepare \
		LOCAL_MIGRATION_OPERATION_ID="" \
		LOCAL_MIGRATION_OPERATION_CONFIRM="" \
		node ../scripts/local-migration-workflow.mjs

# 非交互环境执行同一次 ready 操作；成功必须包含 apply、读回和后端重启。
migrate_execute:
	@LOCAL_MIGRATION_WORKFLOW_MODE=execute \
		LOCAL_MIGRATION_OPERATION_ID="$(MIGRATE_OPERATION_ID_FROM_COMMAND_ENV)" \
		LOCAL_MIGRATION_OPERATION_CONFIRM="$(MIGRATE_OPERATION_CONFIRM_FROM_COMMAND_ENV)" \
		node ../scripts/local-migration-workflow.mjs

# 只读检查工作区、目标身份和 Atlas revision；不执行 migration。
migrate_status:
	@node ../scripts/local-migration.mjs status

# 只读核对现库存量升级规则；不停止后端，不进行预演写入或正式 apply。
migrate_audit:
	@node ../scripts/local-migration.mjs audit

# 兼容旧习惯：裸目标进入高层 prepare；显式目标确认只供 operation service 复用低层 plan。
migrate_plan:
	@if [ -z "$(MIGRATE_TARGET_CONFIRM_FROM_COMMAND_ENV)" ]; then \
		LOCAL_MIGRATION_WORKFLOW_MODE=prepare \
			LOCAL_MIGRATION_OPERATION_ID="" \
			LOCAL_MIGRATION_OPERATION_CONFIRM="" \
			node ../scripts/local-migration-workflow.mjs; \
	else \
		LOCK_FILE="$$(git rev-parse --git-path plush-local-migration.lock)"; \
		mkdir -p "$$(dirname "$$LOCK_FILE")"; \
		LOCAL_MIGRATION_TARGET_CONFIRM="$(MIGRATE_TARGET_CONFIRM_FROM_COMMAND_ENV)" \
			$(LOCAL_MIGRATION_LOCK) "$$LOCK_FILE" node ../scripts/local-migration.mjs plan; \
	fi

# 兼容旧习惯：裸目标在 TTY 中恢复 ready operation；完整低层确认只供 operation service 使用。
migrate_apply:
	@if [ -z "$(MIGRATE_CONFIRM_FROM_COMMAND_ENV)" ] || [ -z "$(MIGRATE_MAINTENANCE_CONFIRM_FROM_COMMAND_ENV)" ]; then \
		LOCAL_MIGRATION_WORKFLOW_MODE=resume \
			LOCAL_MIGRATION_OPERATION_ID="" \
			LOCAL_MIGRATION_OPERATION_CONFIRM="" \
			node ../scripts/local-migration-workflow.mjs; \
	else \
		LOCK_FILE="$$(git rev-parse --git-path plush-local-migration.lock)"; \
		mkdir -p "$$(dirname "$$LOCK_FILE")"; \
		LOCAL_MIGRATION_CONFIRM="$(MIGRATE_CONFIRM_FROM_COMMAND_ENV)" \
			LOCAL_MIGRATION_MAINTENANCE_CONFIRM="$(MIGRATE_MAINTENANCE_CONFIRM_FROM_COMMAND_ENV)" \
			$(LOCAL_MIGRATION_LOCK) "$$LOCK_FILE" node ../scripts/local-migration.mjs apply; \
	fi

.PHONY: print_db_url
print_db_url:
	@go run ./cmd/dburl -conf ./configs/dev/config.yaml -safe-target && echo

.PHONY: seed_role_demo_admins
# 仅给账号命令传入对应凭据，目标检查和实际写入由 Go 命令负责。
seed_role_demo_admins:
	@node ../scripts/local-admin-command.mjs seed-role-demo-admins

.PHONY: reset_local_admin_password
reset_local_admin_password:
	@node ../scripts/local-admin-command.mjs reset-local-admin-password

.PHONY: migrate_set
# 通用 revision 标记入口已封闭；异常修复必须走带备份、指纹和读回证据的专项 runbook。
migrate_set:
	@echo "ERROR: make migrate_set 已封闭；不得用 revision 标记跳过失败 migration 或 checksum mismatch"
	@exit 1

.PHONY: ent_generate
# 用 ent generate 生成 ent 代码
ent_generate:
	go run -mod=mod entgo.io/ent/cmd/ent generate --feature sql/execquery --target ./internal/data/model/ent ./internal/data/model/schema

.PHONY: data
# 最推荐流程：只生成 diff，不自动 apply
data: ent_migrate ent_generate
	@echo "[data] 生成完成；交付前运行 make migrate_check 和 make migrate_audit。空库生成通过不表示现库存量可升级。"

.PHONY: db_create
db_create:
	@if [ -z "$$DB_URL" ]; then \
		echo "ERROR: DB_URL is not set"; exit 1; \
	fi
	@DB_URL="$$DB_URL" node ../scripts/lib/postgres-url.mjs create | { \
			read DBNAME || exit 1; \
			read ADMIN_URL || exit 1; \
		echo "Creating database $$DBNAME ..."; \
		if ! psql "$$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$$DBNAME\""; then \
			found=$$(psql "$$ADMIN_URL" -XAtq -v ON_ERROR_STOP=1 -c "SELECT 1 FROM pg_database WHERE datname = '$$DBNAME'") && test "$$found" = 1; \
		fi; \
	}

INVENTORY_PG_DB_URL ?=
BOM_LOT_PG_DB_URL ?=
PURCHASE_RECEIPT_PG_DB_URL ?=
PURCHASE_RETURN_PG_DB_URL ?=

.PHONY: inventory_pg_createdb inventory_migrate_status inventory_migrate_apply inventory_pg_test inventory_pg_dropdb
inventory_pg_createdb:
	@INVENTORY_PG_DB_URL="$(INVENTORY_PG_DB_URL)" bash ../scripts/inventory-pg.sh createdb
inventory_migrate_status:
	@INVENTORY_PG_DB_URL="$(INVENTORY_PG_DB_URL)" bash ../scripts/inventory-pg.sh status
inventory_migrate_apply:
	@INVENTORY_PG_DB_URL="$(INVENTORY_PG_DB_URL)" bash ../scripts/inventory-pg.sh apply
inventory_pg_test:
	@INVENTORY_PG_DB_URL="$(INVENTORY_PG_DB_URL)" bash ../scripts/inventory-pg.sh test
inventory_pg_dropdb:
	@INVENTORY_PG_DB_URL="$(INVENTORY_PG_DB_URL)" bash ../scripts/inventory-pg.sh dropdb

.PHONY: bom_lot_pg_createdb bom_lot_migrate_status bom_lot_migrate_apply bom_lot_pg_test bom_lot_pg_dropdb
bom_lot_pg_createdb:
	@BOM_LOT_PG_DB_URL="$(BOM_LOT_PG_DB_URL)" bash ../scripts/bom-lot-pg.sh createdb
bom_lot_migrate_status:
	@BOM_LOT_PG_DB_URL="$(BOM_LOT_PG_DB_URL)" bash ../scripts/bom-lot-pg.sh status
bom_lot_migrate_apply:
	@BOM_LOT_PG_DB_URL="$(BOM_LOT_PG_DB_URL)" bash ../scripts/bom-lot-pg.sh apply
bom_lot_pg_test:
	@BOM_LOT_PG_DB_URL="$(BOM_LOT_PG_DB_URL)" bash ../scripts/bom-lot-pg.sh test
bom_lot_pg_dropdb:
	@BOM_LOT_PG_DB_URL="$(BOM_LOT_PG_DB_URL)" bash ../scripts/bom-lot-pg.sh dropdb

.PHONY: purchase_receipt_pg_createdb purchase_receipt_migrate_status purchase_receipt_migrate_apply purchase_receipt_pg_test purchase_receipt_pg_dropdb
purchase_receipt_pg_createdb:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh createdb
purchase_receipt_migrate_status:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh status
purchase_receipt_migrate_apply:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh apply
purchase_receipt_pg_test:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh test
purchase_receipt_pg_dropdb:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh dropdb

# Reuse the guarded local transactional test database for workflow terminal-race tests.
.PHONY: workflow_pg_test populated_upgrade_pg_test critical_transactions_pg_test
workflow_pg_test:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh test-workflow

# Exercise a real populated history checkpoint in a unique disposable database.
populated_upgrade_pg_test:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh test-populated-upgrade

# Mandatory transaction/concurrency gate for Source Documents, purchase receipts,
# receipt adjustments, source-driven production/outsourcing/quality/finance facts,
# inventory/SKU/reservation/shipment facts, ProcessRuntime domain commands, and
# Workflow terminal updates. The script sets the guarded PG test flags so these
# tests cannot silently pass through t.Skip.
critical_transactions_pg_test:
	@PURCHASE_RECEIPT_PG_DB_URL="$(PURCHASE_RECEIPT_PG_DB_URL)" bash ../scripts/purchase-receipt-pg.sh test-critical

.PHONY: purchase_return_pg_createdb purchase_return_migrate_status purchase_return_migrate_apply purchase_return_pg_test purchase_return_pg_dropdb
purchase_return_pg_createdb:
	@PURCHASE_RETURN_PG_DB_URL="$(PURCHASE_RETURN_PG_DB_URL)" bash ../scripts/purchase-return-pg.sh createdb
purchase_return_migrate_status:
	@PURCHASE_RETURN_PG_DB_URL="$(PURCHASE_RETURN_PG_DB_URL)" bash ../scripts/purchase-return-pg.sh status
purchase_return_migrate_apply:
	@PURCHASE_RETURN_PG_DB_URL="$(PURCHASE_RETURN_PG_DB_URL)" bash ../scripts/purchase-return-pg.sh apply
purchase_return_pg_test:
	@PURCHASE_RETURN_PG_DB_URL="$(PURCHASE_RETURN_PG_DB_URL)" bash ../scripts/purchase-return-pg.sh test
purchase_return_pg_dropdb:
	@PURCHASE_RETURN_PG_DB_URL="$(PURCHASE_RETURN_PG_DB_URL)" bash ../scripts/purchase-return-pg.sh dropdb

.PHONY: help
help:
	@node ../scripts/dev-commands.mjs server

.DEFAULT_GOAL := help


# ========================
# Local Dev Run (替代 kratos run，避免 LuLu 每次弹窗)
# ========================

MAIN_PKG ?= ./cmd/server
DEV_BIN ?= ./bin/server-dev
ARGS ?=

# Chromium refuses to start as root with its sandbox enabled. Only the local
# Make entry opts in on Linux root shells; the server re-checks OS and euid.
DEV_PDF_ALLOW_LOCAL_NO_SANDBOX := $(if $(and $(filter linux,$(GOHOSTOS)),$(filter 0,$(shell id -u 2>/dev/null))),1,0)

.PHONY: dev_ports_preflight dev_preflight dev_build
# validate the complete tracked/local bundle before any local runtime action.
dev_ports_preflight:
	@node ../scripts/dev-ports.mjs --check --project-root ..

# fail closed before stopping or starting a local server; this check never applies migrations.
dev_preflight: dev_ports_preflight
	@node ../scripts/local-runtime-preflight.mjs --mode database

# build dev binary (stable path)
dev_build:
	@mkdir -p $(dir $(DEV_BIN))
	@echo ">>> building $(DEV_BIN) from $(MAIN_PKG)"
	@go build -ldflags "-X main.Version=$(VERSION)" -o $(DEV_BIN) $(MAIN_PKG)

.PHONY: run run_yoyoosun
# ensure a healthy backend exists; source changes are applied by dev_restart
run: export ERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG := 1
run: export ERP_PDF_ALLOW_LOCAL_NO_SANDBOX := $(DEV_PDF_ALLOW_LOCAL_NO_SANDBOX)
run: dev_ports_preflight
	@node ../scripts/local-runtime-start.mjs --ensure $(ARGS)

# run the local backend with the stable yoyoosun customer context.
run_yoyoosun: export ERP_CUSTOMER_KEY := yoyoosun
run_yoyoosun: run

.PHONY: dev
# alias of run
dev: run

.PHONY: dev_stop
# stop only listeners whose cwd belongs to this repository; foreign listeners fail closed.
dev_stop: dev_ports_preflight
	@node ../scripts/local-runtime-control.mjs

.PHONY: dev_restart dev_restart_yoyoosun
# restart current workspace, reusing matching verified build inputs
dev_restart: export ERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG := 1
dev_restart: export ERP_PDF_ALLOW_LOCAL_NO_SANDBOX := $(DEV_PDF_ALLOW_LOCAL_NO_SANDBOX)
dev_restart: dev_ports_preflight
	@node ../scripts/local-runtime-start.mjs $(ARGS)

.PHONY: dev_rebuild dev_status
dev_rebuild: export ERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG := 1
dev_rebuild: export ERP_PDF_ALLOW_LOCAL_NO_SANDBOX := $(DEV_PDF_ALLOW_LOCAL_NO_SANDBOX)
dev_rebuild: dev_ports_preflight
	@node ../scripts/local-runtime-start.mjs --rebuild $(ARGS)

dev_status: dev_ports_preflight
	@node ../scripts/local-runtime-control.mjs --status

.PHONY: dev_logs
# Watch the verified backend without holding the migration/restart lock.
dev_logs: dev_ports_preflight
	@node ../scripts/local-runtime-console.mjs --follow $(ARGS)

.PHONY: dev_database_roles
# Provision database-specific least-privilege accounts through the deployment policy.
dev_database_roles:
	@node ../scripts/local-database-roles.mjs $(ARGS)

WORKBENCH_DB_CLI := ../web/dev-server/productChangeDbCli.mjs

.PHONY: workbench workbench_restart workbench_stop
# 启动控制台前端和专用库，在当前终端显示两边的日志。
workbench workbench_restart:
	@node $(WORKBENCH_DB_CLI) start
	@node $(WORKBENCH_DB_CLI) logs & \
		log_pid=$$!; \
		trap 'kill "$$log_pid" 2>/dev/null || :; wait "$$log_pid" 2>/dev/null || :' EXIT; \
		pnpm --dir ../web $(if $(filter workbench_restart,$@),restart:workbench,start:workbench)

workbench_stop:
	@pnpm --dir ../web stop:workbench

.PHONY: workbench_status workbench_logs
workbench_status:
	@status=0; pnpm --dir ../web run status:workbench || status=1; \
		node $(WORKBENCH_DB_CLI) status || status=1; exit $$status

workbench_logs:
	@pnpm --dir ../web run logs:workbench $(ARGS)

.PHONY: workbench_db
# 启动需求变更专用库并在当前终端跟随日志，ARGS=status 查状态，ARGS=backup 备份。
workbench_db:
	@node $(WORKBENCH_DB_CLI) "$(or $(strip $(ARGS)),run)"

# restart the local backend with the stable yoyoosun customer context.
dev_restart_yoyoosun: export ERP_CUSTOMER_KEY := yoyoosun
dev_restart_yoyoosun: dev_restart

.PHONY: clean_dev
# clean dev binary
clean_dev: export PLUSH_DEV_BIN := $(DEV_BIN)
clean_dev:
	@case "$$PLUSH_DEV_BIN" in ./bin/server-dev|bin/server-dev) ;; *) echo "仅允许清理 bin/server-dev"; exit 1;; esac
	@test ! -L bin && test ! -L bin/server-dev || { echo "开发二进制路径包含链接，停止清理"; exit 1; }
	@rm -f ./bin/server-dev

# 只处理本项目带标记的本机镜像。清理授权只接受同次命令行的预览摘要。
KEEP_IMAGES ?= 4
.PHONY: docker_prune image_gc
docker_prune image_gc: export PLUSH_LOCAL_IMAGE_NAME := $(IMAGE_NAME)
docker_prune image_gc: export PLUSH_KEEP_IMAGES := $(KEEP_IMAGES)
docker_prune image_gc: export PLUSH_IMAGE_CONFIRM := $(if $(filter command,$(origin CONFIRM)),$(CONFIRM))
docker_prune image_gc:
	@node ../scripts/local-docker-images.mjs $@

.PHONY: build_server push_server

# 仅供本地/开发环境额外打固定 tag；正式部署必须使用 manifest 固定的不可变镜像，禁止 dev/latest。
FIXED_TAG ?= dev

# 构建服务器镜像（在 server/ 目录执行）
build_server:
	docker build \
		--label "dev.plush.local-server=$(IMAGE_NAME)" \
		$(foreach image,NODE_BUILDER_IMAGE GO_BUILDER_IMAGE RUNTIME_BASE_IMAGE,$(if $(strip $($(image))),--build-arg "$(image)=$($(image))")) \
		--build-arg GIT_SHA="$(GIT_SHA)" \
		--build-arg GIT_SHA_SHORT="$(GIT_SHA_SHORT)" \
		--build-arg BUILD_TIME="$(BUILD_TIME)" \
		--build-arg IMAGE_TAG="$(IMAGE_TAG)" \
		-f Dockerfile \
		-t $(IMAGE_NAME):$(IMAGE_TAG) \
		-t $(IMAGE_NAME):$(FIXED_TAG) ..

# 推送服务器镜像
push_server:
	@if [ -z "$(IMAGE_REGISTRY)" ]; then echo "ERROR: IMAGE_REGISTRY is empty"; exit 1; fi
	docker push $(IMAGE_NAME):$(IMAGE_TAG)
	docker push $(IMAGE_NAME):$(FIXED_TAG)
