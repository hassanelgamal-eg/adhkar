#!/usr/bin/env python3
"""Check the release-signed APK offline, including an alarm into a dead process."""
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PKG = 'io.github.hassanelgamal_eg.twa'
ACTIVITY = PKG + '/.MainActivity'
TITLE = 'صلّ على النبي ﷺ'
BODY = 'اللهم صل على محمد عدد ما ذكره الذاكرون وغفل عن ذكره الغافلون'
TAB_NAMES = ('أذكار الصباح', 'أذكار المساء', 'أذكار النوم', 'بعد الصلاة', 'التذكير')
TAB_SHORT = ('الصباح', 'المساء', 'النوم', 'بعد الصلاة', 'التذكير')
ACTUAL_APK = 'adhkar.apk'
LOG = []


def record(value):
    LOG.append(value)
    print(value, flush=True)
    Path('emulator-test.txt').write_text('\n'.join(LOG) + '\n')


def adb(*args, check=True):
    return subprocess.run(['adb', *args], check=check, capture_output=True).stdout


def shell(*args, check=True):
    return adb('shell', *args, check=check).decode('utf-8', errors='replace').strip()


def wait_for(fn, seconds, reason, delay=1):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if value := fn():
            return value
        time.sleep(delay)
    raise AssertionError(reason)


def hierarchy():
    shell('uiautomator', 'dump', '/sdcard/adhkar-ui.xml')
    return ET.fromstring(adb('exec-out', 'cat', '/sdcard/adhkar-ui.xml'))


def text(node):
    return node.get('text', '') or node.get('content-desc', '')


def find(root, label):
    return next((n for n in root.iter('node') if text(n) == label), None)


def has(root, label):
    return find(root, label) is not None


def tap_node(node):
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds', '')))
    shell('input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))


def ui(label, seconds=20):
    def locate():
        n = find(hierarchy(), label)
        return n if n is not None else None
    # Leaf XML nodes are falsey even when present.
    return wait_for(lambda: (n,) if (n := locate()) is not None else None, seconds, 'Missing UI: ' + label)[0]


def tap(label):
    tap_node(ui(label))


def tap_tab(name):
    names = {name, TAB_SHORT[TAB_NAMES.index(name)]}
    def tab():
        for group in hierarchy().iter('node'):
            if group.get('class') != 'android.widget.TabWidget': continue
            for node in group.iter('node'):
                if names.intersection((node.get('text') or '', node.get('content-desc') or '')):
                    return (node,)
        return None
    tap_node(wait_for(tab, 18, 'Missing tab: ' + name)[0])


def count_value(value):
    def locate():
        root = hierarchy()
        return any(text(n) == value or text(n) == value + ' من ٣' for n in root.iter('node'))
    wait_for(locate, 15, 'Missing counter value: ' + value)


def tap_count(value):
    root = hierarchy()
    node = find(root, value)
    if node is None:
        node = find(root, value + ' من ٣')
    if node is None:
        raise AssertionError('Counter missing')
    tap_node(node)


def shot(name):
    png = adb('exec-out', 'screencap', '-p')
    assert png.startswith(b'\x89PNG\r\n\x1a\n') and len(png) > 1000
    Path(name + '.png').write_bytes(png)


def start():
    assert 'Status: ok' in shell('am', 'start', '-W', '-n', ACTIVITY)


def process_id():
    return shell('pidof', PKG, check=False)


def all_alarms():
    return shell('dumpsys', 'alarm')


def alarms():
    result = []
    lines = all_alarms().splitlines()
    for i, line in enumerate(lines):
        if 'Alarm{' in line and PKG in line and ('RTC_WAKEUP' in line or 'type 0' in line):
            if any(PKG + '.REMINDER' in entry for entry in lines[i:i + 5]):
                result.append(line.strip() + ' REMINDER')
    return result


def interval_alarm():
    # AlarmManager registration excludes history and app-level counts.
    return [line for line in alarms() if 'REMINDER' in line]


def notification():
    dump = shell('dumpsys', 'notification', '--noredact')
    active = dump.split('Notification List:', 1)[-1].split('Snoozed notifications:', 1)[0]
    records = re.split(r'(?=NotificationRecord\()', active)
    return dump if any(f'pkg={PKG}' in rec[:330] and BODY in rec for rec in records) else ''


def crash_log():
    logs = adb('logcat', '-d', '-b', 'crash', '-v', 'brief').decode()
    assert PKG not in logs, logs
    logs = adb('logcat', '-d', '-s', 'chromium:E', 'AndroidRuntime:E').decode(errors='replace')
    assert not re.search(r'Uncaught (?:TypeError|ReferenceError|SyntaxError)|FATAL EXCEPTION', logs), logs


def main():
    adb('install', '-r', ACTUAL_APK)
    sdk = int(shell('getprop', 'ro.build.version.sdk'))
    if sdk >= 33:
        shell('pm', 'grant', PKG, 'android.permission.POST_NOTIFICATIONS')
    if sdk >= 31:
        shell('cmd', 'appops', 'set', PKG, 'SCHEDULE_EXACT_ALARM', 'allow')
    adb('logcat', '-c')
    shell('cmd', 'connectivity', 'airplane-mode', 'enable')
    shell('svc', 'wifi', 'disable')
    shell('svc', 'data', 'disable')
    assert shell('settings', 'get', 'global', 'airplane_mode_on') == '1'
    def offline():
        state = shell('dumpsys', 'connectivity')
        line = next((x.strip() for x in state.splitlines() if 'Active default network:' in x), '')
        Path('emulator-network.txt').write_text(line + '\n' + shell('ip', 'route', 'show', 'table', 'all'))
        return line.lower().split(':')[-1].strip() in ('none', 'null', '-1')
    wait_for(offline, 24, 'Android did not disconnect its default network after enabling airplane mode')
    start()
    ui(TAB_NAMES[0]); ui('التالي'); shot('adhkar-section')
    for name in TAB_NAMES:
        tap_tab(name)
        root = hierarchy()
        assert any(n.get('class') == 'android.widget.TextView' and text(n) == name for n in root.iter('node')), name
        if name != TAB_NAMES[-1]: assert has(root, 'التالي'), name
    record(f'PASS Android API {sdk}, airplane mode with no active default network, all five tabs')

    tap_tab(TAB_NAMES[0]); tap('التالي')
    tap_count('٠'); count_value('١'); shot('adhkar-counter')
    tap('تراجع'); count_value('٠'); tap_count('٠'); count_value('١')
    shell('am', 'force-stop', PKG); start(); count_value('١')
    record('PASS count, undo and count persistence after force-stop and relaunch')

    tap_tab(TAB_NAMES[-1]); ui('جرّب دلوقتي'); shot('adhkar-reminder')
    tap('جرّب دلوقتي')
    # AudioService logs active tracks including the package's UID on AOSP.
    package_dump = shell('dumpsys', 'package', PKG)
    uid = re.search(r'\b(?:userId|appId)=(\d+)', package_dump).group(1)
    audio = shell('dumpsys', 'audio')
    Path('emulator-audio.txt').write_text('\n'.join(line for line in audio.splitlines() if uid in line))
    assert any(uid in line and ('started' in line.lower() or 'state:2' in line.lower())
               for line in audio.splitlines()), 'No playback start for app UID in AudioService'
    record('PASS preview audio started on AudioService')

    field = next(n for n in hierarchy().iter('node') if n.get('class') == 'android.widget.EditText'
                 and 'عدد الدقائق' in text(n))
    tap_node(field)
    shell('input', 'keyevent', 'KEYCODE_MOVE_END', 'KEYCODE_DEL', 'KEYCODE_DEL', 'KEYCODE_DEL', 'KEYCODE_DEL')
    shell('input', 'text', '2')
    shell('input', 'keyevent', 'ENTER')
    tap('تذكير متكرر')
    wait_for(lambda: any(n.get('class') == 'android.widget.EditText' and text(n).split(',')[0].strip() == '2'
                         for n in hierarchy().iter('node')), 15, 'Could not enter a two-minute interval')
    tap('تفعيل التذكير المتكرر')
    wait_for(interval_alarm, 12, 'AlarmManager did not register the interval')
    before = process_id()
    assert before
    shell('input', 'keyevent', 'HOME')
    def kill_background():
        shell('am', 'kill', PKG)
        return not process_id()
    wait_for(kill_background, 16, 'Could not kill background process without force-stop')
    assert 'stopped=false' in shell('dumpsys', 'package', PKG)
    assert interval_alarm(), 'Alarm disappeared after ordinary process kill'
    record(f'App process {before} gone after HOME + am kill, package not force-stopped, native alarm still scheduled')
    payload = wait_for(notification, 148, 'No Android notification with reminder text after closing app', 3)
    notification_lines = [line.strip() for line in payload.splitlines()
                          if PKG in line or BODY in line or 'salat' in line]
    Path('emulator-notification.txt').write_text('\n'.join(notification_lines) + '\n')
    assert 'android.resource://' + PKG + '/raw/salat' in payload, 'Channel does not have the custom sound URI'
    shell('cmd', 'statusbar', 'expand-notifications')
    time.sleep(2); shot('adhkar-closed-notification'); shell('cmd', 'statusbar', 'collapse')
    record('PASS two-minute interval delivered specified native notification offline after normal process death, custom salat URI set')
    assert interval_alarm(), 'Interval did not re-arm'

    shell('am', 'force-stop', PKG)
    assert 'stopped=true' in shell('dumpsys', 'package', PKG)
    assert not interval_alarm(), 'Force-stopped package unexpectedly retained an active alarm'
    assert not notification(), 'Force-stop did not dismiss existing notification'
    record('PASS negative case: Android Force stop marked package stopped and removed the scheduled alarm')
    start()
    wait_for(interval_alarm, 12, 'Alarm was not restored on relaunch')
    tap('تفعيل التذكير المتكرر')
    wait_for(lambda: not interval_alarm(), 12, 'Disabling interval did not cancel alarm')
    record('PASS relaunch restored alarm; disabling reminder cancelled it')

    tap('إضافة')
    wait_for(alarms, 12, 'Adding a fixed daily time did not schedule an Android alarm')
    tap('حذف')
    wait_for(lambda: not alarms(), 12, 'Removing the daily time did not cancel its alarm')
    record('PASS a fixed daily time registers an Android alarm; removing it cancels the alarm')
    crash_log()
    record('PASS no Android crashes or uncaught WebView errors observed during this smoke test')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        record('FAIL: ' + repr(error))
        try:
            Path('emulator-hierarchy.xml').write_text(ET.tostring(hierarchy(), encoding='unicode'))
            shot('adhkar-failure')
            Path('emulator-alarm-debug.txt').write_text(all_alarms())
            Path('emulator-logcat.txt').write_bytes(adb('logcat', '-d', '-t', '1800'))
        except Exception as capture_error:
            record('Diagnostics: ' + repr(capture_error))
        raise
