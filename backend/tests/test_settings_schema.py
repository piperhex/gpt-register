from __future__ import annotations

import ast
import unittest
from pathlib import Path


BACKEND_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = BACKEND_ROOT / "config"
EDITOR_PATH = BACKEND_ROOT / "webui" / "config_editor.py"

# These aliases remain readable for upgrades from older deployments, while the
# Settings tab exposes their canonical replacements instead of duplicate inputs.
COMPATIBILITY_ALIASES = {
    "SUB2API_API_URL",
    "SUB2API_API_TOKEN",
    "SUB2_CODEX_API_BASE",
    "SUB2_CODEX_API_TOKEN",
}


def _editable_fields() -> list[dict]:
    tree = ast.parse(EDITOR_PATH.read_text(encoding="utf-8"), filename=str(EDITOR_PATH))
    for node in tree.body:
        if not isinstance(node, ast.Assign):
            continue
        if any(isinstance(target, ast.Name) and target.id == "EDITABLE_FIELDS" for target in node.targets):
            value = ast.literal_eval(node.value)
            if isinstance(value, list):
                return value
    raise AssertionError("EDITABLE_FIELDS literal was not found")


def _runtime_setting_keys() -> set[str]:
    keys: set[str] = set()
    for path in CONFIG_DIR.glob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Name):
                continue
            if node.func.id != "apply_env_overrides" or len(node.args) < 2:
                continue
            schema = node.args[1]
            if not isinstance(schema, ast.Dict):
                continue
            for key in schema.keys:
                value = ast.literal_eval(key)
                if isinstance(value, str):
                    keys.add(value)
    return keys


class SettingsSchemaTests(unittest.TestCase):
    def test_every_user_setting_is_available_in_the_settings_tab(self) -> None:
        fields = _editable_fields()
        editable_keys = [str(field["key"]) for field in fields]
        self.assertEqual(len(editable_keys), len(set(editable_keys)), "Settings keys must be unique")

        runtime_keys = _runtime_setting_keys()
        self.assertEqual(runtime_keys - set(editable_keys), COMPATIBILITY_ALIASES)
        self.assertFalse(set(editable_keys) - runtime_keys, "Settings contains keys with no runtime override")


if __name__ == "__main__":
    unittest.main()
