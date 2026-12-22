.PHONY: setup dev dev-mod check test release

MINECRAFT ?= 26.4

setup:
	@command -v bun >/dev/null || { echo "Install bun first."; exit 1; }
	git config core.hooksPath .githooks
	bun install --frozen-lockfile

dev: dev-mod

dev-mod:
	python3 mod/build.py $(MINECRAFT)
	@echo "Copy the jar from out/mod into your profile's mods folder and restart the game."

check:
	bunx tsc --noEmit
	bun test
	sh -n install.sh

test: check

release:
	@test -n "$(VERSION)" || { echo "Say which version: make $@ VERSION=1.2.3"; exit 1; }
	./scripts/release.sh $(VERSION)
