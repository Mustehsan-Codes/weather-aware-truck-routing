"""pyproject.toml and requirements.txt must declare the same runtime pins."""

import re
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]


def test_pyproject_dependencies_match_requirements_txt():
    pyproject = (BACKEND_DIR / "pyproject.toml").read_text()
    block = re.search(r"^dependencies = \[(.*?)^\]", pyproject, flags=re.MULTILINE | re.DOTALL)
    assert block is not None
    declared = set(re.findall(r'"([^"]+)"', block.group(1)))

    requirements = (BACKEND_DIR / "requirements.txt").read_text().splitlines()
    pinned = {line.strip() for line in requirements if line.strip() and not line.startswith("#")}

    assert declared == pinned
