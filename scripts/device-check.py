#!/usr/bin/env python3
"""
Drives the app on an Android emulator like a person would, and checks what tests and the browser
preview cannot: that the database survives a restart, that files get in and out through the
system's own windows, that a hundred megabytes of Record's file fit through, that photos are
copied and removed, that the day turns while the app sleeps.

    python3 scripts/device-check.py <app.apk> <folder for the results>

Needs `adb` and one running emulator with a "google_apis" image: some checks look into the app's
own files, which takes `adb root`. The workflow .github/workflows/device.yml prepares all that.

Every check stands on its own: when one fails, its screen is photographed, the app is started
again and the next one runs. The results are in results.md, the pictures and what the screens
held beside it.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import sqlite3
import subprocess
import sys
import time
import traceback
import xml.etree.ElementTree as ElementTree
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = "com.netherm3.record"
FIXTURE = ROOT / "src/backup/__tests__/fixtures/record-everything.json"
DATA = f"/data/data/{APP}"
TABS = ("Головна", "Тренування", "Тіло", "Досягнення", "Налаштування")
# From this version an app can have a language of its own. Below it the check picks Ukrainian in
# the app, and the system's windows stay in English.
APP_LANGUAGES = 33


class CheckFailed(Exception):
    pass


class LeftOut(Exception):
    """The check cannot be made on this Android; the app has nothing to do with it."""


@dataclass
class Node:
    text: str
    label: str
    kind: str
    package: str
    enabled: bool
    checked: bool
    focused: bool
    clickable: bool
    left: int
    top: int
    right: int
    bottom: int

    @property
    def middle(self) -> tuple[int, int]:
        return (self.left + self.right) // 2, (self.top + self.bottom) // 2

    def says(self, words: str, part: bool) -> bool:
        return any(words in said if part else words == said for said in (self.text, self.label) if said)


class Phone:
    def __init__(self, apk: Path, out: Path):
        self.apk = apk
        self.out = out
        self.pictures = 0
        self.api = int(self.shell("getprop ro.build.version.sdk").strip())
        self.measure()

    def measure(self) -> None:
        """The size of the screen in pixels, and how many pixels make a dp."""
        size = re.search(r"(\d+)x(\d+)\s*$", self.shell("wm size").strip())
        self.width, self.height = (int(size[1]), int(size[2])) if size else (1080, 2400)
        density = re.search(r"(\d+)\s*$", self.shell("wm density").strip())
        self.dp = int(density[1]) / 160 if density else 2.625

    # --- adb

    def adb(self, *args: str, timeout: int = 120, check: bool = True) -> str:
        done = subprocess.run(["adb", *args], capture_output=True, timeout=timeout)
        output = done.stdout.decode("utf-8", "replace")
        if check and done.returncode != 0:
            raise CheckFailed(f"adb {' '.join(args)[:200]}: {output}{done.stderr.decode('utf-8', 'replace')}")
        return output

    def shell(self, command: str, timeout: int = 120, check: bool = False) -> str:
        return self.adb("shell", command, timeout=timeout, check=check)

    def files(self, folder: str) -> list[str]:
        return [line for line in self.shell(f"ls -1 {DATA}/{folder} 2>/dev/null").splitlines() if line.strip()]

    # --- looking

    def nodes(self) -> list[Node]:
        for _ in range(4):
            found = self.read_screen()
            stuck = any("isn't responding" in node.text and APP not in node.text for node in found)
            wait = next((node for node in found if node.text == "Wait"), None)
            if not (stuck and wait):
                return found
            # The emulator's own launcher gives up now and then while the machine is busy.
            self.shell(f"input tap {wait.middle[0]} {wait.middle[1]}")
            time.sleep(2)
        return found

    def read_screen(self) -> list[Node]:
        for _ in range(4):
            self.shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml", timeout=60)
            try:
                # Now and then the file is not there or breaks off in the middle.
                screen = ElementTree.fromstring(self.shell("cat /sdcard/ui.xml 2>/dev/null").strip())
                break
            except ElementTree.ParseError:
                time.sleep(1)
        else:
            raise CheckFailed("the screen could not be read")

        found = []
        for item in screen.iter("node"):
            box = re.match(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", item.get("bounds", ""))
            if not box:
                continue
            flag = lambda name: item.get(name) == "true"  # noqa: E731
            found.append(
                Node(
                    text=item.get("text", ""),
                    label=item.get("content-desc", ""),
                    kind=item.get("class", "").rsplit(".", 1)[-1],
                    package=item.get("package", ""),
                    enabled=flag("enabled"),
                    checked=flag("checked"),
                    focused=flag("focused"),
                    clickable=flag("clickable"),
                    left=int(box[1]),
                    top=int(box[2]),
                    right=int(box[3]),
                    bottom=int(box[4]),
                )
            )
        return found

    def look(self, words: str, part: bool = False, field: bool = False, nodes: list[Node] | None = None) -> Node | None:
        """The smallest thing on the screen that says these words."""
        fitting = [
            node
            for node in (self.nodes() if nodes is None else nodes)
            if node.says(words, part)
            and (node.kind == "EditText") == field
            and 0 <= node.middle[1] <= self.height
            and node.bottom > node.top
        ]
        return min(fitting, key=lambda node: (node.bottom - node.top) * (node.right - node.left), default=None)

    def see(self, words: str, part: bool = False, seconds: int = 20, field: bool = False) -> Node:
        end = time.time() + seconds
        while time.time() < end:
            node = self.look(words, part, field)
            if node:
                return node
            time.sleep(0.7)
        self.shot("not-on-the-screen")
        raise CheckFailed(f"nothing on the screen says “{words}”")

    def find(self, words: str, part: bool = False, field: bool = False, screens: int = 12) -> Node:
        """Scrolls down until the words come into view: well inside the screen, or at the end of the page."""
        before = None
        for _ in range(screens):
            nodes = self.nodes()
            node = self.look(words, part, field, nodes)
            places = [(item.text, item.label, item.top) for item in nodes]
            if node and (node.middle[1] < self.height * 0.8 or places == before):
                return node
            if places == before:
                break
            before = places
            self.scroll(0.45)
        self.shot("not-down-the-screen")
        raise CheckFailed(f"nothing down the screen says “{words}”")

    def shot(self, name: str) -> None:
        self.pictures += 1
        with open(self.out / f"{self.pictures:02d}-{name}.png", "wb") as picture:
            subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=picture, timeout=60)

    def keep_screen(self, name: str) -> None:
        lines = [
            f"[{n.left},{n.top}][{n.right},{n.bottom}] {n.package} {n.kind}{' focused' if n.focused else ''}"
            f"{'' if n.enabled else ' disabled'} text={n.text!r} label={n.label!r}"
            for n in self.nodes()
        ]
        (self.out / f"{name}.screen.txt").write_text("\n".join(lines))

    # --- touching

    def tap(self, node: Node) -> None:
        x, y = node.middle
        self.shell(f"input tap {x} {y}")
        time.sleep(0.8)

    def press(self, words: str, part: bool = False, seconds: int = 20) -> None:
        self.tap(self.see(words, part, seconds))

    def scroll(self, share: float) -> None:
        """Moves the page up by a share of the screen; a negative share moves it down."""
        x = self.width // 2
        start = int(self.height * (0.72 if share > 0 else 0.35))
        self.shell(f"input swipe {x} {start} {x} {int(start - self.height * share)} 450")
        time.sleep(0.9)

    def fill(self, label: str, text: str) -> None:
        """Types into a field in place of what it holds."""
        field = self.find(label, field=True)
        self.tap(field)
        if field.text:
            # To the end of the line, then a backspace for every letter.
            self.shell("input keyevent 123" + " 67" * len(field.text))
        self.shell(f"input text '{text}'")
        time.sleep(0.4)
        self.hide_keyboard()

    def keyboard_top(self) -> int | None:
        """Where the keyboard begins, or None while it is hidden."""
        if "mInputShown=true" not in self.shell("dumpsys input_method"):
            return None
        window = self.shell("dumpsys window InputMethod")
        region = re.search(r"touchable region=SkRegion\(\((\d+),(\d+),(\d+),(\d+)\)", window)
        return int(region[2]) if region else None

    def hide_keyboard(self) -> None:
        for key in (111, 4):
            if "mInputShown=true" not in self.shell("dumpsys input_method"):
                return
            self.shell(f"input keyevent {key}")
            time.sleep(0.8)

    def back(self) -> None:
        self.shell("input keyevent 4")
        time.sleep(1)

    # --- the app

    def install(self) -> None:
        for left in (2, 1, 0):
            try:
                self.adb("install", "-r", str(self.apk), timeout=150)
                break
            except subprocess.TimeoutExpired:
                # Now and then an emulator that has just started never answers.
                if left == 0:
                    raise
                self.adb("kill-server")
                self.adb("wait-for-device")
                self.adb("root", check=False)
                time.sleep(5)
        speak_ukrainian(self)

    def start(self, home: str = TABS[0]) -> str:
        said = self.shell(f"am start -W -n {APP}/.MainActivity", timeout=90)
        end = time.time() + 60
        while not self.tab_of(home):
            if home == TABS[0] and self.api < APP_LANGUAGES and self.tab_of("Home"):
                self.choose_ukrainian()
                break
            need(time.time() < end, f"the app did not come up with the tab “{home}”")
            time.sleep(0.7)
        return said

    def restart(self, home: str = TABS[0]) -> str:
        self.shell(f"am force-stop {APP}")
        time.sleep(1)
        return self.start(home)

    def choose_ukrainian(self) -> None:
        """Picks in the app what a Ukrainian phone would have given it: the emulator is American."""
        self.tab("Settings")
        for choice in ("Українська", "кг", "см"):
            self.tap(self.find(choice))
        self.tab(TABS[0])

    def tab_of(self, name: str, nodes: list[Node] | None = None) -> Node | None:
        """The tab with this name in the bar at the bottom, however narrow."""
        for node in self.nodes() if nodes is None else nodes:
            if node.label == name and node.package == APP and node.top > self.height * 0.75:
                return node
        return None

    def tab(self, name: str) -> None:
        end = time.time() + 20
        while not (node := self.tab_of(name)):
            need(time.time() < end, f"no tab “{name}”")
            time.sleep(0.7)
        self.tap(node)
        time.sleep(0.6)

    def in_front(self) -> str:
        """The window the person looks at, as package/activity."""
        found = re.search(r"(?:mResumedActivity|topResumedActivity)[^\n]*? ([\w.]+/[\w.$]+)", self.shell("dumpsys activity activities"))
        return found[1] if found else ""

    def database(self) -> sqlite3.Connection:
        """A copy of the app's database as it is now."""
        folder = self.out / "database"
        folder.mkdir(exist_ok=True)
        for old in folder.iterdir():
            old.unlink()
        for name in self.files("files/SQLite"):
            self.adb("pull", f"{DATA}/files/SQLite/{name}", str(folder / name))
        found = next(folder.glob("*.db"), None)
        if not found:
            raise CheckFailed("the app has no database")
        return sqlite3.connect(found)

    def rows(self, query: str) -> list[tuple]:
        with self.database() as database:
            return database.execute(query).fetchall()

    def tell_media(self, path: str) -> None:
        """Has the system notice that a file of the shared storage came or went."""
        if self.api >= 30:
            self.shell("content call --uri content://media/ --method scan_volume --arg external_primary", timeout=120)
        else:
            self.shell(f"am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://{path}")
            time.sleep(2)

    def give_file(self, source: Path) -> None:
        """Puts a file into the phone's Downloads, where the system's file picker shows it."""
        self.adb("push", str(source), f"/sdcard/Download/{source.name}", timeout=300)
        self.tell_media(f"/sdcard/Download/{source.name}")

    def choose_file(self, name: str) -> None:
        """Finds a file in the system's file picker and picks it."""
        time.sleep(2)
        for _ in range(3):
            node = self.look(name) or self.look(name, part=True)
            if node:
                self.choose_row(node)
                return
            self.open_downloads()
            time.sleep(1.5)
        raise CheckFailed(f"the file picker does not show {name}")

    def open_downloads(self) -> None:
        roots = self.look("Show roots")
        if roots:
            self.tap(roots)
            downloads = [n for n in self.nodes() if n.says("Downloads", False) and n.left < self.width * 0.6]
            if downloads:
                self.tap(downloads[-1])

    def choose_row(self, row: Node) -> None:
        if self.api >= 26:
            self.tap(row)
            return
        # The old picker leaves a script's touches unanswered and listens to keys.
        x, y = row.middle
        for _ in range(40):
            self.shell("input keyevent 20")
            focused = [n for n in self.nodes() if n.focused and n.kind != "RecyclerView"]
            if any(n.left <= x <= n.right and n.top <= y <= n.bottom for n in focused):
                self.shell("input keyevent 66")
                time.sleep(1)
                return
        raise CheckFailed(f"the file picker did not take {row.text}")


def need(ok: object, words: str) -> None:
    if not ok:
        raise CheckFailed(words)


# --- the checks, in the order they run ---------------------------------------------------------


def starts(phone: Phone) -> str:
    """The app starts and shows its first screen"""
    took = re.search(r"TotalTime: (\d+)", phone.restart())
    phone.see("Кімната рекордів")
    phone.shot("home-empty")
    return f"first screen in {took[1]} ms" if took else ""


def keeps_results(phone: Phone) -> str:
    """A result is saved, said to be the first, and still there after a restart"""
    phone.tap(phone.find("Записати результат"))
    phone.fill("Повторення", "12")
    phone.shot("form")
    phone.tap(phone.find("Зберегти"))
    phone.see("Перший результат", part=True)
    phone.shot("first-result")
    phone.restart()
    phone.find("Підтягування, 12", part=True)
    phone.shot("after-restart")
    need(phone.rows("SELECT reps FROM entries") == [(12,)], "the database does not hold the result")
    return ""


def keeps_tabs_on_screen(phone: Phone) -> str:
    """All five tabs stay on the screen, whichever have been open"""
    narrowest = phone.width
    for name in (*TABS[1:], *reversed(TABS[:-1])):
        phone.tab(name)
        nodes = phone.nodes()
        for each in TABS:
            node = phone.tab_of(each, nodes)
            width = node.right - node.left if node else 0
            need(node and node.right <= phone.width and width >= 30 * phone.dp, f"with “{name}” open, the tab “{each}” is {width / phone.dp:.0f} dp wide")
            narrowest = min(narrowest, width)
    phone.shot("tabs")
    return f"the narrowest was {narrowest / phone.dp:.0f} dp wide"


def goes_back(phone: Phone) -> str:
    """Back closes a page, returns to the first tab and then leaves the app"""
    phone.tab("Налаштування")
    phone.tap(phone.find("Лічильники"))
    phone.see("Початок тренувань")
    phone.back()
    phone.see("Резервна копія")
    phone.back()
    phone.see("Кімната рекордів")
    phone.back()
    time.sleep(2)
    front = phone.in_front()
    need(front and not front.startswith(APP), f"the app is still in front: {front}")
    phone.start()
    return ""


def reaches_a_goal(phone: Phone) -> str:
    """A goal is set, and the result that reaches it says so"""
    phone.tap(phone.find("Підтягування, 12", part=True))
    phone.see("Зберегти ціль")
    phone.fill("Повторення", "20")
    phone.tap(phone.find("Зберегти ціль"))
    phone.find("Ціль: 20", part=True)
    phone.shot("goal")
    phone.restart()
    phone.tap(phone.find("Записати результат"))
    phone.fill("Повторення", "20")
    phone.tap(phone.find("Зберегти"))
    phone.shot("goal-reached")
    phone.see("Ціль досягнуто: 20", part=True)
    return ""


def corrects_and_brings_back(phone: Phone) -> str:
    """A result is corrected, deleted and brought back"""
    phone.tab("Тренування")
    phone.tap(phone.find("Підтягування, 20", part=True))
    phone.see("Зміна запису")
    phone.fill("Повторення", "21")
    phone.tap(phone.find("Зберегти"))
    phone.tap(phone.find("Підтягування, 21", part=True))
    phone.tap(phone.find("Видалити запис"))
    phone.see("Запис видалено.")
    phone.shot("deleted")
    need(phone.rows("SELECT COUNT(*) FROM entries WHERE reps IN (20, 21) AND deleted_at IS NULL") == [(0,)], "the result is still there")
    phone.press("Повернути")
    phone.find("Підтягування, 21", part=True)
    need(phone.rows("SELECT reps FROM entries WHERE reps > 12 AND deleted_at IS NULL") == [(21,)], "the result did not come back")
    return ""


def keeps_choices(phone: Phone) -> str:
    """A skin, a language and an item of the camp can be chosen and outlive a restart"""
    hat = "Головний убір: в'язана шапка"
    phone.press("Змінити вигляд табору")
    phone.tap(phone.find("в'язана шапка", part=True))
    phone.find(hat)
    phone.shot("camp-hat")
    try:
        for skin, name in (("День. Світла і чиста", "day"), ("Ніч. Темна і спокійна", "night")):
            phone.restart()
            phone.tab("Налаштування")
            phone.tap(phone.find(skin))
            phone.shot(f"{name}-settings")
            phone.restart()
            phone.shot(f"{name}-home")
            phone.tab("Тренування")
            phone.shot(f"{name}-journal")
        phone.tab("Налаштування")
        phone.tap(phone.find("English"))
        phone.see("Settings")
        phone.restart("Home")
        phone.shot("english-home")
        phone.choose_ukrainian()
        phone.press("Змінити вигляд табору")
        phone.find(hat)
    finally:
        phone.restart()
        phone.tab("Налаштування")
        phone.tap(phone.find("Табір. Сутінки біля багаття"))
    return ""


def shows_fields_over_keyboard(phone: Phone) -> str:
    """The last field of the form can be seen while it is typed into"""
    phone.tap(phone.find("Записати результат"))
    field = phone.find("Посилання на результат", part=True, field=True)
    phone.tap(field)
    time.sleep(1.5)
    top = phone.keyboard_top()
    phone.shot("keyboard")
    phone.keep_screen("keyboard")
    focused = next((n for n in phone.nodes() if n.focused and n.kind == "EditText"), None)
    need(top, "no keyboard came up")
    need(focused, "no field took the keyboard")
    need(focused.bottom <= top, f"the field ends at {focused.bottom}, under the keyboard that begins at {top}")
    return f"field ends at {focused.bottom}, keyboard begins at {top}"


def picks_a_far_day(phone: Phone) -> str:
    """The calendar logs a result for a day long ago"""
    phone.tap(phone.find("Записати результат"))
    phone.press("Сьогодні")
    phone.shot("calendar")
    for _ in range(3):
        phone.press("Попередній рік")
    year = dt.date.fromisoformat(phone.shell("date +%Y-%m-%d").strip()).year - 3
    phone.tap(phone.find("15 ", part=True))
    phone.fill("Повторення", "9")
    phone.tap(phone.find("Зберегти"))
    phone.see("Кімната рекордів")
    days = [row[0] for row in phone.rows("SELECT date FROM entries WHERE reps = 9")]
    need(len(days) == 1 and days[0].startswith(f"{year}-") and days[0].endswith("-15"), f"logged for {days}")
    return days[0]


def turns_the_day(phone: Phone) -> str:
    """A morning weigh-in goes to the new day though the app slept with the old one"""
    phone.shell("settings put global auto_time 0")
    now = dt.datetime.fromisoformat(phone.shell("date +%Y-%m-%dT%H:%M:%S").strip())
    try:
        phone.tab("Тіло")
        phone.fill("Вага, кг", "80")
        phone.press("Записати вагу")
        phone.see("80 кг", part=True)
        phone.shell("input keyevent 3")
        time.sleep(2)
        morning = (now + dt.timedelta(days=1)).replace(hour=7, minute=30)
        phone.shell(f"date {morning:%m%d%H%M%Y}.00", check=True)
        phone.shell("am broadcast -a android.intent.action.TIME_SET")
        time.sleep(1)
        phone.shell(f"am start -n {APP}/.MainActivity")
        time.sleep(2)
        phone.hide_keyboard()
        phone.see("Записати вагу")
        phone.shot("next-morning")
        phone.fill("Вага, кг", "79.5")
        phone.press("Записати вагу")
        phone.see("79,5 кг", part=True)
        weights = phone.rows("SELECT date, kg FROM body_weights ORDER BY date")
        need([kg for _, kg in weights] == [80, 79.5], f"the weigh-ins are {weights}")
        return ", ".join(f"{day}: {kg}" for day, kg in weights)
    finally:
        phone.shell(f"date {now + dt.timedelta(minutes=2):%m%d%H%M%Y}.00")
        phone.shell("settings put global auto_time 1")


def make_photo(path: Path) -> Path:
    """A picture as large as a phone's camera takes."""
    from PIL import Image  # not needed by the other checks

    Image.effect_noise((3000, 4000), 90).convert("RGB").save(path, quality=90)
    return path


def keeps_photos(phone: Phone) -> str:
    """A photo is taken from the gallery, survives without the original, and goes when deleted"""
    picture = make_photo(phone.out / "front.jpg")
    phone.adb("push", str(picture), "/sdcard/Pictures/front.jpg")
    picture.unlink()
    phone.tell_media("/sdcard/Pictures/front.jpg")
    phone.tab("Тіло")
    phone.tap(phone.find("Додати перше фото"))
    phone.see("Візуальний щоденник")
    phone.shot("photos-empty")
    phone.tap(phone.find("Додати фото з галереї"))
    time.sleep(4)
    phone.shot("photo-picker")
    phone.keep_screen("photo-picker")
    thumbs = [n for n in phone.nodes() if n.package != APP and "Photo taken" in n.label]
    if thumbs:
        phone.tap(thumbs[0])
    else:
        # An Android without the photo picker shows its window for files.
        phone.choose_file("front.jpg")
    for words in ("Add (1)", "Add", "Done", "Select", "OPEN", "Open"):
        button = phone.look(words)
        if button:
            phone.tap(button)
            break
    phone.see("Фото за", part=True, seconds=30)
    phone.shot("photo-added")
    kept = phone.files("files/progress-photos")
    need(len(kept) == 1, f"the app keeps {kept}")

    phone.shell("rm /sdcard/Pictures/front.jpg")
    phone.tell_media("/sdcard/Pictures/front.jpg")
    phone.press("Фото за", part=True)
    phone.shot("photo-open")
    phone.tap(phone.find("Видалити фото"))
    phone.tap(phone.find("Так, видалити"))
    time.sleep(2)
    need(phone.files("files/progress-photos") == [], "the picture stayed after the photo was deleted")
    return ""


def big_export(folder: Path, results: int, megabytes: int) -> Path:
    """Record's full file as heavy as his real one may be: thousands of results, cans with pictures."""
    export = json.loads(FIXTURE.read_text(encoding="utf-8"))
    workouts = export["collections"]["workouts"]
    first = dt.date(2023, 1, 1)
    for index in range(results):
        day = first + dt.timedelta(days=index % 1400)
        exercise, count = [
            ("Підтягування", f"{8 + index % 12}"),
            ("Підтягування", f"{4 + index % 6} (+{10 + index % 5 * 2.5:g} кг)"),
            ("Відтискання", f"{30 + index % 40}"),
            ("Біг 5 км", f"{22 + index % 6}:{index % 60:02d} (5 км)"),
            ("Бруси", f"{10 + index % 20} (0:{20 + index % 40})"),
        ][index % 5]
        workouts[f"made{index:05d}"] = {"exercise": exercise, "count": count, "date": day.isoformat(), "createdAt": 1_700_000_000_000 + index}
    picture = "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3ODk" * 15_000
    export["collections"]["can_photos"] = {
        f"can{index:04d}": {"image": f"data:image/jpeg;base64,{picture}"} for index in range(megabytes * 1024 * 1024 // len(picture))
    }
    path = folder / "kimnata-rekordiv-2026-12-28.json"
    path.write_text(json.dumps(export, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return path


def memory(phone: Phone) -> int:
    found = re.search(r"TOTAL PSS:\s+(\d+)", phone.shell(f"dumpsys meminfo {APP}"))
    return int(found[1]) // 1024 if found else 0


def brings_record_over(phone: Phone) -> str:
    """Record's full file of a hundred megabytes comes in through the system's file picker"""
    if phone.api < 26:
        raise LeftOut("this Android's window for files hides files put there by a script")
    had = phone.rows("SELECT COUNT(*) FROM entries")[0][0]
    file = big_export(phone.out, results=3000, megabytes=100)
    size = file.stat().st_size // 1024 // 1024
    phone.give_file(file)
    file.unlink()
    phone.tab("Налаштування")
    phone.tap(phone.find("Перенести з Record"))
    phone.see("Як перенести")
    phone.shot("import")
    before = memory(phone)
    phone.tap(phone.find("Вибрати файл"))
    time.sleep(2)
    phone.shot("file-picker")
    phone.keep_screen("file-picker")
    phone.choose_file("kimnata-rekordiv-2026-12-28.json")
    began = time.time()
    peak = before
    while time.time() - began < 240:
        peak = max(peak, memory(phone))
        if phone.look("Результатів у файлі", part=True) or phone.look("Не вдалося", part=True):
            break
    took = time.time() - began
    phone.shot("import-found")
    phone.see("Результатів у файлі", part=True, seconds=5)
    phone.keep_screen("import-found")
    need(phone.files("cache/DocumentPicker") == [], "the copy the picker made was not removed")
    phone.tap(phone.find("Перенести"))
    phone.see("Готово.", part=True, seconds=60)
    phone.shot("import-done")

    entries = phone.rows("SELECT COUNT(*) FROM entries")[0][0]
    need(entries == had + 3019, f"{entries} entries instead of {had + 3019}")
    note = phone.rows("SELECT note, video_url FROM entries WHERE id = '0AbPullupsPlain01'")
    need(note == [("після наряду, \"легко\"", "https://youtu.be/abc?t=1&x=2")], f"the note came in as {note}")
    profile = dict(phone.rows("SELECT key, value FROM profile"))
    need(profile.get("heightCm") == "181", f"the height came in as {profile.get('heightCm')}")
    need(profile.get("smokeFreeSince") == '"2024-08-24"', "the second counter did not come in")
    phone.shell("rm -f /sdcard/Download/kimnata-rekordiv-2026-12-28.json")
    return f"{size} MB read in {took:.0f} s, memory {before} MB before, {peak} MB at most"


def need_long_history(phone: Phone) -> None:
    if phone.rows("SELECT COUNT(*) FROM entries")[0][0] < 1000:
        raise LeftOut("no long history came in")


def looks_right_full(phone: Phone) -> str:
    """The screens with a long history: pictures to look at"""
    need_long_history(phone)
    took = re.search(r"TotalTime: (\d+)", phone.restart())
    phone.shot("full-home")
    phone.scroll(0.6)
    phone.shot("full-home-records")
    phone.tab("Тренування")
    time.sleep(1)
    phone.shot("full-journal")
    phone.tap(phone.find("Підтягування"))
    time.sleep(1)
    phone.shot("full-journal-pullups")
    phone.tab("Тіло")
    time.sleep(1)
    phone.shot("full-body")
    phone.find("Карта пропорцій")
    phone.shot("full-body-map")
    phone.tab("Досягнення")
    time.sleep(1)
    phone.shot("full-awards")
    return f"first screen in {took[1]} ms" if took else ""


def opens_links(phone: Phone) -> str:
    """The link of a result opens outside the app"""
    need_long_history(phone)
    phone.tab("Тренування")
    phone.tap(phone.find("Відео", screens=20))
    end = time.time() + 20
    while time.time() < end:
        time.sleep(2)
        front = phone.in_front()
        if front and not front.startswith(APP):
            break
    phone.shot("link")
    phone.shell("input keyevent 3")
    need(front and not front.startswith(APP), f"still in {front}")
    phone.start()
    return front


def saves_and_restores(phone: Phone) -> str:
    """A backup leaves through the share sheet and brings everything back to an empty app"""
    had = {table: phone.rows(f"SELECT COUNT(*) FROM {table} WHERE deleted_at IS NULL")[0][0] for table in ("entries", "body_weights", "body_measurements", "goals", "exercises")}
    phone.tab("Налаштування")
    phone.tap(phone.find("Резервна копія"))
    phone.press("Зберегти копію")
    time.sleep(5)
    front = phone.in_front()
    phone.shot("share-sheet")
    need("Chooser" in front or "Resolver" in front or "share" in front.lower(), f"no share sheet but {front}")
    phone.back()
    phone.see("готовий", part=True)
    names = [name for name in phone.files("cache") if name.startswith("record-backup-")]
    need(len(names) == 1, f"the cache holds {names}")
    copy = phone.out / names[0]
    phone.adb("pull", f"{DATA}/cache/{names[0]}", str(copy))
    held = json.loads(copy.read_text(encoding="utf-8"))
    need(len(held["entries"]) == had["entries"], f"{len(held['entries'])} entries in the file, {had['entries']} on the phone")

    phone.tap(phone.find("Зберегти таблицю"))
    time.sleep(5)
    phone.shot("share-table")
    phone.back()
    phone.see("Таблиця", part=True)

    if phone.api < 26:
        raise LeftOut(f"{had['entries']} entries left through the share sheet; its window for files hides files put there by a script")
    phone.give_file(copy)
    phone.shell(f"pm clear {APP}", check=True)
    speak_ukrainian(phone)
    phone.start()
    phone.tab("Налаштування")
    phone.tap(phone.find("Резервна копія"))
    phone.tap(phone.find("Вибрати файл"))
    phone.choose_file(copy.name)
    phone.tap(phone.find("Додати дані з файлу"))
    phone.see("Готово.", part=True, seconds=60)
    phone.shot("restored")
    now = {table: phone.rows(f"SELECT COUNT(*) FROM {table} WHERE deleted_at IS NULL")[0][0] for table in had}
    need(now == had, f"came back as {now}, was {had}")
    size = copy.stat().st_size // 1024
    copy.unlink()
    return f"{had['entries']} entries, {size} KB"


def comes_to_a_new_phone(phone: Phone) -> str:
    """Android's own backup brings the history to a fresh install and leaves the photos out"""
    if phone.api < 28:
        raise LeftOut("this Android makes no backup for a script")
    had = phone.rows("SELECT COUNT(*) FROM entries")[0][0]
    folder = f"{DATA}/files/progress-photos"
    phone.shell(f"mkdir -p {folder} && echo picture > {folder}/check.jpg && chown -R $(stat -c %U:%G {DATA}/files) {folder}")
    transport = "com.android.localtransport/.LocalTransport" if phone.api >= 29 else "android/com.android.internal.backup.LocalTransport"
    phone.shell(f"input keyevent 3; bmgr enable true; bmgr transport {transport}")
    said = phone.shell(f"bmgr backupnow {APP}", timeout=300)
    need("Success" in said, f"Android made no backup: {said}")

    phone.adb("uninstall", APP)
    phone.install()
    phone.shell(f"bmgr restore 1 {APP}", timeout=300)
    speak_ukrainian(phone)
    phone.start()
    has = phone.rows("SELECT COUNT(*) FROM entries")[0][0]
    need(has == had, f"{has} entries came back out of {had}")
    need(phone.files("files/progress-photos") == [], "the photos went into the backup")
    return f"{has} entries"


def opens_every_screen(phone: Phone) -> str:
    """Every screen behind the settings opens"""
    opened = []
    for name in ("Лічильники", "Свої вправи", "Свої заміри", "Як це працює", "Підтримати автора"):
        phone.tab("Налаштування")
        phone.tap(phone.find(name))
        time.sleep(1.5)
        phone.shot(f"screen-{len(opened) + 1}")
        opened.append(name)
        phone.press("Назад")
    phone.tab("Головна")
    phone.press("Змінити вигляд табору")
    time.sleep(1.5)
    phone.shot("camp")
    phone.press("Назад")
    return ", ".join(opened)


def fits_small_and_large_type(phone: Phone) -> str:
    """A small phone with large type: pictures to look at"""
    try:
        phone.shell("wm size 720x1280; wm density 320; settings put system font_scale 1.3")
        time.sleep(3)
        phone.measure()
        phone.restart()
        phone.shot("small-home")
        phone.tap(phone.find("Записати результат"))
        phone.tap(phone.find("Біг"))
        time.sleep(0.6)
        phone.shot("small-form")
        phone.scroll(0.5)
        phone.shot("small-form-fields")
        phone.back()
        phone.tab("Тренування")
        phone.shot("small-journal")
        phone.tab("Тіло")
        phone.shot("small-body")
        return keeps_tabs_on_screen(phone)
    finally:
        phone.shell("wm size reset; wm density reset; settings put system font_scale 1.0")
        time.sleep(3)
        phone.measure()


def fits_the_largest_type(phone: Phone) -> str:
    """The largest type Android offers: pictures to look at"""
    try:
        phone.shell("settings put system font_scale 2.0")
        time.sleep(3)
        phone.restart()
        phone.shot("huge-home")
        phone.tap(phone.find("Записати результат"))
        phone.tap(phone.find("Сьогодні"))
        phone.shot("huge-form")
        phone.scroll(0.6)
        phone.shot("huge-form-fields")
        phone.find("Зберегти")
        phone.shot("huge-form-end")
        phone.back()
        phone.tab("Тренування")
        phone.tap(phone.find("Підтягування"))
        phone.shot("huge-journal")
        phone.tab("Тіло")
        phone.shot("huge-body")
        phone.find("Записати заміри")
        phone.shot("huge-body-parts")
        phone.scroll(0.6)
        phone.shot("huge-body-map")
        phone.tab("Досягнення")
        phone.shot("huge-awards")
        phone.tab("Налаштування")
        phone.scroll(0.6)
        phone.shot("huge-settings")
        phone.tap(phone.find("Лічильники"))
        phone.shot("huge-counters")
        phone.back()
        return keeps_tabs_on_screen(phone)
    finally:
        phone.shell("settings put system font_scale 1.0")
        time.sleep(3)


def moves_the_camp(phone: Phone) -> str:
    """The campfire moves, and in the camp the picture stays in place while the choices scroll"""
    from PIL import Image, ImageChops

    scene = phone.see("Лицар відпочиває", part=True)
    box = (scene.left, scene.top, scene.right, scene.bottom)
    seen = []
    # Uneven pauses: the fire repeats itself every 1.3 seconds, and even ones may fall in step.
    for pause in (0.1, 0.5, 0.2, 0.7, 0.3, 0):
        with open(phone.out / "moment.png", "wb") as picture:
            subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=picture, timeout=60)
        seen.append(Image.open(phone.out / "moment.png").convert("L").crop(box))
        time.sleep(pause)
    (phone.out / "moment.png").unlink()
    parts = [sum(ImageChops.difference(seen[0], later).point(lambda value: value > 24 and 255).histogram()[255:]) for later in seen[1:]]
    share = max(parts) / (seen[0].width * seen[0].height)
    need(share > 0.0005, f"the picture stands still: {share:.3%} of it changed")

    phone.press("Змінити вигляд табору")
    # The first scrolls take the title away, from then on the picture is at the top.
    phone.scroll(0.4)
    phone.scroll(0.3)
    before = phone.see("Лицар відпочиває", part=True)
    phone.scroll(0.3)
    phone.shot("camp-scrolled")
    after = phone.see("Лицар відпочиває", part=True)
    need((before.top, before.bottom) == (after.top, after.bottom), f"the picture moved from {before.top} to {after.top}")
    return f"up to {share:.1%} of the picture changes"


def shows_icon_and_splash(phone: Phone) -> str:
    """The icon among the apps and the first moments of a start: pictures to look at"""
    phone.shell(f"am force-stop {APP}; input keyevent 3")
    time.sleep(2)
    phone.shell(f"input swipe {phone.width // 2} {int(phone.height * 0.85)} {phone.width // 2} {int(phone.height * 0.2)} 300")
    time.sleep(2)
    phone.shot("apps")
    phone.shell(f"input keyevent 3; am force-stop {APP}")
    time.sleep(2)
    phone.shell(
        f"am start -n {APP}/.MainActivity & "
        "for i in 1 2 3 4 5 6; do screencap -p /sdcard/start$i.png; done; wait",
        timeout=60,
    )
    for index in range(1, 7):
        phone.adb("pull", f"/sdcard/start{index}.png", str(phone.out / f"start-{index}.png"))
    phone.shell("rm -f /sdcard/start*.png")
    phone.start()
    return ""


def follows_the_region(phone: Phone) -> str:
    """The first start takes the language and the units from the phone"""
    if phone.api < APP_LANGUAGES:
        raise LeftOut("this Android has no language per app")
    said = []
    try:
        for locale, pounds in (("en-US", True), ("en-GB", False)):
            phone.shell(f"pm clear {APP}", check=True)
            phone.shell(f"cmd locale set-app-locales {APP} --user 0 --locales {locale}")
            phone.start("Home")
            phone.tab("Settings")
            chosen = [n.label for n in phone.nodes() if n.checked and n.label in ("kg", "lb", "cm", "in")]
            said.append(f"{locale}: {', '.join(chosen)}")
            need(("lb" in chosen) == pounds, f"{locale} got {chosen}")
        phone.shot("american-settings")
        return "; ".join(said)
    finally:
        phone.shell(f"pm clear {APP}", check=True)
        speak_ukrainian(phone)


def fits_a_tablet(phone: Phone) -> str:
    """A tablet, upright and on its side: pictures to look at"""
    try:
        for name, size in (("tablet", "1600x2560"), ("tablet-wide", "2560x1600")):
            phone.shell(f"wm size {size}; wm density 320")
            time.sleep(4)
            phone.measure()
            phone.restart()
            phone.shot(f"{name}-home")
            phone.tab("Тренування")
            phone.shot(f"{name}-journal")
        return ""
    finally:
        phone.shell("wm size reset; wm density reset")
        time.sleep(4)
        phone.measure()


CHECKS = [
    starts,
    keeps_results,
    keeps_tabs_on_screen,
    goes_back,
    reaches_a_goal,
    corrects_and_brings_back,
    keeps_choices,
    shows_fields_over_keyboard,
    picks_a_far_day,
    turns_the_day,
    keeps_photos,
    brings_record_over,
    looks_right_full,
    opens_links,
    saves_and_restores,
    comes_to_a_new_phone,
    opens_every_screen,
    moves_the_camp,
    fits_small_and_large_type,
    fits_the_largest_type,
    fits_a_tablet,
    shows_icon_and_splash,
    follows_the_region,
]


def speak_ukrainian(phone: Phone) -> None:
    if phone.api >= APP_LANGUAGES:
        phone.shell(f"cmd locale set-app-locales {APP} --user 0 --locales uk-UA")


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    apk, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)

    subprocess.run(["adb", "root"], check=True, timeout=60)
    time.sleep(3)
    subprocess.run(["adb", "wait-for-device"], check=True, timeout=120)
    phone = Phone(apk, out)
    phone.install()
    phone.shell("settings put global window_animation_scale 0; settings put global transition_animation_scale 0")
    phone.shell("logcat -c")

    lines = [
        f"Android {phone.shell('getprop ro.build.version.release').strip()}, {phone.width}×{phone.height}",
        "",
        "| Check | Result | Notes |",
        "| --- | --- | --- |",
    ]
    failed = 0
    for check in CHECKS:
        name = (check.__doc__ or check.__name__).strip()
        began = time.time()
        try:
            if check is not CHECKS[0]:
                phone.restart()
            notes = check(phone)
            result = "passed"
        except LeftOut as reason:
            result = "left out"
            notes = str(reason)
        except Exception as error:  # noqa: BLE001 - whatever went wrong, the other checks still count
            failed += 1
            result = "**failed**"
            notes = str(error).replace("\n", " ").replace("|", "\\|")[:400]
            traceback.print_exc()
            try:
                phone.shot(f"failed-{check.__name__}")
                phone.keep_screen(f"failed-{check.__name__}")
            except Exception:  # noqa: BLE001
                traceback.print_exc()
        print(f"{result:>10}  {time.time() - began:5.0f} s  {name}  {notes}", flush=True)
        lines.append(f"| {name} | {result} | {notes} |")

    log = phone.shell("logcat -d", timeout=120)
    (out / "logcat.txt").write_text(log)
    crashes = [line for line in log.splitlines() if ("FATAL EXCEPTION" in line or "ANR in" in line or "E ReactNativeJS" in line)]
    mine = [line for line in crashes if APP in line or "ReactNativeJS" in line or "FATAL" in line]
    lines += ["", f"Crashes and errors in the log: {len(mine)}", *[f"- `{line[:300]}`" for line in mine[:20]]]
    (out / "results.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return 1 if failed or mine else 0


if __name__ == "__main__":
    sys.exit(main())
