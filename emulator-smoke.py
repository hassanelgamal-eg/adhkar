#!/usr/bin/env python3
"""Dump Android accessibility state for the WebView smoke test."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

OUTPUT = Path('emulator-hierarchy.xml')
REMOTE = '/sdcard/adhkar-ui.xml'


def run_adb(*args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(['adb', *args], check=check, text=True, capture_output=True)


def dump_hierarchy() -> ET.Element:
    result = run_adb('shell', 'uiautomator', 'dump', REMOTE, check=False)
    if result.returncode:
        raise RuntimeError(f'UI hierarchy dump failed: {result.stderr.strip()}')
    xml = run_adb('exec-out', 'cat', REMOTE).stdout
    OUTPUT.write_text(xml, encoding='utf-8')
    return ET.fromstring(xml)


def node_summary(root: ET.Element) -> list[dict[str, str]]:
    nodes = []
    for node in root.iter('node'):
        attrs = node.attrib
        label = attrs.get('text', '') or attrs.get('content-desc', '')
        bounds = attrs.get('bounds', '')
        if label or attrs.get('clickable') == 'true':
            nodes.append({
                'text': attrs.get('text', ''),
                'description': attrs.get('content-desc', ''),
                'class': attrs.get('class', ''),
                'clickable': attrs.get('clickable', ''),
                'selected': attrs.get('selected', ''),
                'bounds': bounds,
            })
    return nodes


def main() -> None:
    root = dump_hierarchy()
    nodes = node_summary(root)
    size = run_adb('shell', 'wm', 'size').stdout.strip()
    print(f'EMULATOR_SIZE {size}')
    print(f'UI_HIERARCHY {OUTPUT} bytes={OUTPUT.stat().st_size} nodes={len(nodes)}')
    print('ACCESSIBILITY_NODES ' + json.dumps(nodes, ensure_ascii=False))


if __name__ == '__main__':
    main()
