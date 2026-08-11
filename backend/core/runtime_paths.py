# -*- coding: utf-8 -*-
"""Cross-platform resource and writable-data paths for the desktop sidecar."""
from __future__ import annotations

import os
import sys
from pathlib import Path


DATA_DIR_ENV = "GPT_FREE_REGISTER_DATA_DIR"
CONFIG_FILE_ENV = "GPT_FREE_REGISTER_CONFIG_FILE"


def resource_root() -> Path:
    """Return the read-only application resource root.

    PyInstaller exposes bundled resources under ``sys._MEIPASS``. During local
    development the backend package root is used instead.
    """
    frozen_root = getattr(sys, "_MEIPASS", None)
    if frozen_root:
        return Path(frozen_root).resolve()
    return Path(__file__).resolve().parent.parent


def data_root() -> Path:
    """Return the writable user-data root selected by the Tauri host."""
    configured = str(os.environ.get(DATA_DIR_ENV) or "").strip()
    root = Path(configured).expanduser() if configured else resource_root()
    root = root.resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def config_file() -> Path:
    configured = str(os.environ.get(CONFIG_FILE_ENV) or "").strip()
    path = Path(configured).expanduser() if configured else data_root() / "settings.json"
    path = path.resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    return path
