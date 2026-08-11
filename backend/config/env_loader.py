# -*- coding: utf-8 -*-
"""Settings persistence for the Tauri desktop application.

The original project used a project-root ``.env`` file. A packaged desktop app
has a read-only resource directory, so runtime configuration now lives in a
versioned JSON document under the platform application-data directory. The
legacy helper names are intentionally retained because the business modules use
them extensively; they no longer read or write a dotenv file.
"""
from __future__ import annotations

import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.runtime_paths import config_file


SETTINGS_SCHEMA_VERSION = 1
EXPLICIT_EMPTY_LIST_ENV_KEYS = {"PROXY_POOL"}
_LOCK = threading.RLock()
_LOADED = False
_SETTINGS_CACHE: dict[str, Any] = {}
_APPLIED_PROCESS_KEYS: set[str] = set()

# Kept for field metadata and compatibility with the original configuration UI.
SECRET_ENV_KEYS: dict[str, str] = {
    "WEBUI_AUTH_CODE": "WebUI 登录授权码",
    "WEBUI_SESSION_SECRET": "WebUI Session Cookie 签名密钥",
    "BROWSER_USE_API_KEY": "Browser Use Cloud API Key",
    "SKYVERN_API_KEY": "Skyvern API Key",
    "ROXY_API_TOKEN": "RoxyBrowser 本地 API Token",
    "PLAN_CHECK_PROXY": "套餐查询专用代理",
    "QQ_IMAP_PASSWORD": "QQ 邮箱 IMAP 授权码",
    "GPTMAIL_API_KEY": "GPTMail API Key",
    "CLOUDFLARE_API_KEY": "Cloudflare Worker API Key",
    "CLOUDFLARE_CUSTOM_AUTH": "Cloudflare Worker x-custom-auth",
    "MAIL_NEST_API_KEY": "MailNest API Key",
    "CLOUDMAIL_AUTH_TOKEN": "CloudMail Authorization Token",
    "CLOUDMAIL_PASSWORD": "CloudMail 登录密码",
    "CPA_MANAGEMENT_KEY": "CPA 管理接口密钥",
    "EXTRACT_LINK_CDK": "提链服务 CDK",
    "SUB2API_API_KEY": "sub2api API Key",
    "SUB2API_API_TOKEN": "sub2api 兼容 Token",
    "SMS_API_KEY": "接码平台 API Key",
    "L_ADMIN_AUTH_CODE": "本地 L 接码服务授权码",
    "H_ADMIN_AUTH_CODE": "本地 H 接码服务授权码",
}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def env_path() -> Path:
    """Compatibility alias returning the desktop settings JSON path."""
    return config_file()


def _new_document() -> dict[str, Any]:
    now = _now()
    return {
        "schema_version": SETTINGS_SCHEMA_VERSION,
        "initialized_at": now,
        "updated_at": now,
        "values": {},
    }


def _read_document() -> dict[str, Any]:
    path = config_file()
    if not path.exists():
        return _new_document()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        # Preserve a corrupt file for diagnosis instead of silently overwriting it.
        backup = path.with_name(f"{path.stem}.invalid-{int(datetime.now().timestamp())}{path.suffix}")
        try:
            path.replace(backup)
        except OSError:
            pass
        return _new_document()
    if not isinstance(raw, dict):
        return _new_document()
    # Accept an early flat-dict prototype as a one-time migration.
    if not isinstance(raw.get("values"), dict):
        raw = {
            **_new_document(),
            "values": {str(k): v for k, v in raw.items() if str(k).isupper()},
        }
    raw["schema_version"] = SETTINGS_SCHEMA_VERSION
    return raw


def _write_document(document: dict[str, Any]) -> None:
    path = config_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    document["schema_version"] = SETTINGS_SCHEMA_VERSION
    document["updated_at"] = _now()
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    tmp.replace(path)


def _stringify_process_value(value: Any) -> str:
    if isinstance(value, bool):
        return "True" if value else "False"
    if isinstance(value, (list, tuple)):
        return "\n".join(str(item) for item in value)
    return "" if value is None else str(value)


def load_env(*, override: bool = False) -> Path:
    """Load persisted settings and expose them to legacy direct getenv calls."""
    del override  # Settings are authoritative; the argument remains for compatibility.
    global _LOADED, _SETTINGS_CACHE, _APPLIED_PROCESS_KEYS
    with _LOCK:
        document = _read_document()
        path = config_file()
        if not path.exists():
            _write_document(document)
        values = {str(k): v for k, v in (document.get("values") or {}).items()}
        for key in _APPLIED_PROCESS_KEYS - set(values):
            os.environ.pop(key, None)
        for key, value in values.items():
            os.environ[key] = _stringify_process_value(value)
        _APPLIED_PROCESS_KEYS = set(values)
        _SETTINGS_CACHE = values
        _LOADED = True
        return path


def ensure_loaded() -> None:
    if not _LOADED:
        load_env()


def env_str(key: str, default: str = "") -> str:
    ensure_loaded()
    value = _SETTINGS_CACHE.get(key)
    if value is None or str(value).strip() == "":
        return default
    return str(value).strip()


def read_env_file() -> dict[str, str]:
    """Return persisted values using the original config-editor interface."""
    load_env()
    return {key: _stringify_process_value(value) for key, value in _SETTINGS_CACHE.items()}


def write_env_values(updates: dict[str, str]) -> list[str]:
    """Atomically update the versioned settings document."""
    if not updates:
        return []
    with _LOCK:
        document = _read_document()
        values = document.setdefault("values", {})
        written: list[str] = []
        for key, value in updates.items():
            key = str(key)
            values[key] = "" if value is None else value
            written.append(key)
        _write_document(document)
        load_env()
        return written


def initialize_defaults(defaults: dict[str, str]) -> list[str]:
    """On first launch/schema upgrade, add missing keys without replacing user data."""
    if not defaults:
        return []
    with _LOCK:
        document = _read_document()
        values = document.setdefault("values", {})
        missing = {str(k): v for k, v in defaults.items() if str(k) not in values}
        if not missing:
            if not config_file().exists():
                _write_document(document)
            load_env()
            return []
        values.update(missing)
        _write_document(document)
        load_env()
        return list(missing)


def _coerce_env_value(raw: Any, default: Any, vtype: str | None = None):
    if vtype is None:
        if isinstance(default, bool):
            vtype = "bool"
        elif isinstance(default, int) and not isinstance(default, bool):
            vtype = "int"
        elif isinstance(default, float):
            vtype = "float"
        elif isinstance(default, (list, tuple)):
            vtype = "list_str_multiline"
        else:
            vtype = "str"
    if vtype == "bool":
        return raw if isinstance(raw, bool) else str(raw).strip().lower() in ("true", "1", "yes", "on", "y")
    if vtype == "int":
        return int(str(raw).strip())
    if vtype == "float":
        return float(str(raw).strip())
    if vtype == "list_str_multiline":
        if isinstance(raw, (list, tuple)):
            return [str(item).strip() for item in raw if str(item).strip()]
        text = str(raw)
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return [str(item).strip() for item in parsed if str(item).strip()]
        except (ValueError, TypeError):
            pass
        return [line.strip() for line in text.splitlines() if line.strip()]
    return str(raw).strip()


def env_value(key: str, default=None, vtype: str | None = None):
    ensure_loaded()
    if key not in _SETTINGS_CACHE:
        return default
    raw = _SETTINGS_CACHE.get(key)
    if str(raw).strip() == "":
        if vtype == "list_str_multiline" and key in EXPLICIT_EMPTY_LIST_ENV_KEYS:
            return []
        return default
    try:
        return _coerce_env_value(raw, default, vtype)
    except (TypeError, ValueError):
        return default


def env_bool(key: str, default: bool = False) -> bool:
    return bool(env_value(key, default, "bool"))


def env_int(key: str, default: int = 0) -> int:
    return int(env_value(key, default, "int"))


def env_float(key: str, default: float = 0.0) -> float:
    return float(env_value(key, default, "float"))


def env_list(key: str, default: list[str] | None = None) -> list[str]:
    return list(env_value(key, default or [], "list_str_multiline"))


def apply_env_overrides(namespace: dict, schema: dict[str, str] | None = None) -> None:
    ensure_loaded()
    keys = schema.keys() if schema else [key for key in namespace if key.isupper()]
    for key in keys:
        if key not in _SETTINGS_CACHE:
            continue
        namespace[key] = env_value(key, namespace.get(key), schema.get(key) if schema else None)
