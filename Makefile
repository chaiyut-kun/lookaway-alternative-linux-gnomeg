UUID := lookaway@chaiyut-kun.github.io
EXT_SRC := $(CURDIR)/extension
EXT_DIR := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)

.PHONY: schemas install enable disable reload status test pack devkit uninstall

schemas:
	glib-compile-schemas $(EXT_SRC)/schemas

install: schemas
	mkdir -p $(dir $(EXT_DIR))
	ln -sfn $(EXT_SRC) $(EXT_DIR)

enable: install
	gnome-extensions enable $(UUID)

disable:
	gnome-extensions disable $(UUID)

reload: disable enable

status:
	gnome-extensions info $(UUID)

test:
	npm test

pack:
	gnome-extensions pack extension --extra-source=lib --extra-source=icons -f -o $(CURDIR)

devkit: install
	dbus-run-session -- gnome-shell --devkit --wayland

uninstall:
	-gnome-extensions disable $(UUID)
	rm -f $(EXT_DIR)
