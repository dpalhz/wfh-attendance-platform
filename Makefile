# Shortcuts for running the platform locally. Run `make` to list them.
COMPOSE := docker compose -f compose.yaml -f compose.local.yaml

.DEFAULT_GOAL := help
.PHONY: help setup dev backend web demo-data test check certs stop reset

help: ## List the available commands
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  make %-10s %s\n", $$1, $$2}'

setup: ## Install, create secrets, start MySQL and MinIO, migrate, create the admin (safe to rerun)
	@bash infra/local/setup.sh

dev: ## Start the backend and the web app in this terminal
	@bash infra/local/start.sh all

backend: ## Start only the gateway and the four gRPC services
	@bash infra/local/start.sh backend

web: ## Start only the web app
	@pnpm dev

demo-data: ## Add six demo employees and their attendance (password: Demo@123456)
	@set -a; . ./.env; set +a; DEMO_PASSWORD="$${DEMO_PASSWORD:-Demo@123456}" ./infra/mysql/seed-demo.sh

test: ## Build and run the verification tests
	@pnpm test

check: ## Lint, type-check, check formatting and run the tests
	@pnpm lint && pnpm typecheck && pnpm format:check && pnpm test

certs: ## Recreate the local gRPC certificates and identity keys
	@rm -rf .secrets/grpc && bash infra/grpc/generate-local-credentials.sh .secrets/grpc >/dev/null 2>&1 && echo "Recreated .secrets/grpc. Restart the backend."

stop: ## Stop MySQL and MinIO and keep their data
	@$(COMPOSE) down

reset: ## Delete all local data (database and files), then run make setup again
	@printf "This deletes the local database and uploaded files. Type yes to continue: "; read answer; [ "$$answer" = yes ] || { echo "Cancelled."; exit 1; }
	@$(COMPOSE) down -v
	@echo "Local data deleted. Run make setup to start again."
